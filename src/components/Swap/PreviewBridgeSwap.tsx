import { testSafe } from '../../preview'
import { useEffect, useRef, useState } from 'react'
import { useSmartWallets } from '@privy-io/react-auth/smart-wallets'
import { isAddress } from 'viem'
import { walletSwapRoutes as routes } from '../BridgeCatalog/catalog'
import { humanToRaw } from '../Ramp/rampRoutes'
import { prepare } from './bridgeSwapQuote'

function SwapForm({ wallet }: { wallet: string }) {
  const { getClientForChain } = useSmartWallets()
  const entry = new URLSearchParams(window.location.search)
  const [index, setIndex] = useState(() => Math.max(0, routes.findIndex(({ from, to }) => from.chain + '/' + from.symbol === entry.get('from') && to.chain + '/' + to.symbol === entry.get('to'))))
  const [amount, setAmount] = useState(entry.get('amount') ?? '1')
  const requestedRecipient = entry.get('recipient')
  const initialRecipient = testSafe && requestedRecipient?.toLowerCase() === testSafe.toLowerCase() ? testSafe : requestedRecipient && isAddress(requestedRecipient) && requestedRecipient.toLowerCase() !== wallet.toLowerCase() ? requestedRecipient : wallet
  const [funding, setFunding] = useState(wallet ? 'privy' : 'safe-deposit')
  const [requireSettlementMode, setRequireSettlementMode] = useState(entry.get('router') === '1')
  const sender = funding === 'safe-deposit' ? testSafe : wallet
  const [recipient, setRecipient] = useState(initialRecipient || testSafe)
  const [quote, setQuote] = useState<Awaited<ReturnType<typeof prepare>>>()
  const [busy, setBusy] = useState(false)
  const [expired, setExpired] = useState(false)
  const [error, setError] = useState('')
  const [hash, setHash] = useState('')
  const sending = useRef(false)
  const mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    if (!quote) return
    const timer = window.setTimeout(() => { setExpired(true); }, Math.max(0, quote.expires - Date.now()))
    return () => { window.clearTimeout(timer); }
  }, [quote])
  const route = routes[index]
  const normalized = amount.trim().replace(',', '.')
  const raw = /^\d+(\.\d+)?$/.test(normalized) ? humanToRaw(normalized, route.from.decimals) : null
  function reset() { setQuote(undefined); setExpired(false); setHash(''); setError('') }
  async function getQuote() {
    if (!raw || raw === '0' || busy) return
    reset(); setBusy(true)
    try { setQuote(await prepare(route, raw, sender, recipient, funding !== 'privy', requireSettlementMode)) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not prepare the swap.') }
    finally { setBusy(false) }
  }
  async function submit() {
    if (!quote || !('calls' in quote) || sending.current || busy || hash) return
    sending.current = true; setBusy(true); setError('')
    try {
      const signer = await getClientForChain({ id: route.from.id })
      if (!mounted.current) return
      if (signer?.account.address.toLowerCase() !== wallet.toLowerCase()) throw Error('Reconnect the quoted Privy wallet.')
      if (Date.now() >= quote.expires) throw Error('Quote expired. Get a fresh quote.')
      setHash(await signer.sendTransaction({ calls: quote.calls }))
    } catch (e) { setError(e instanceof Error ? e.message : 'Wallet submission failed.') }
    finally { setBusy(false); sending.current = false }
  }
  return <section className="ui-panel-shell flex flex-col gap-4 p-6">
    <h2 className="ui-heading-section">Bridge swap</h2>
    <fieldset disabled={busy} onChange={reset} className="flex flex-col gap-3">
      <label className="ui-label">Route<select className="ui-select" value={index} onChange={e => { setIndex(Number(e.target.value)); }}>
        {routes.map(({ selectionId, from, to }, i) => <option key={selectionId} value={i}>{from.symbol} on {from.chain} → {to.label}</option>)}
      </select></label>
      <label className="ui-label">Amount ({route.from.symbol})<input className="ui-input" inputMode="decimal" value={amount} onChange={e => { setAmount(e.target.value); }} /></label>
      <label className="ui-label">Funding method<select className="ui-select" value={funding} onChange={e => setFunding(e.target.value)}>
        {wallet && <option value="privy">Submit with Privy</option>}
        {wallet && <option value="wallet-deposit">Deposit from my Privy wallet</option>}
        {testSafe && <option value="safe-deposit">Deposit from configured Safe</option>}
      </select></label>
      <p className="break-all">Funding wallet: {sender}</p>
      <label><input type="checkbox" checked={requireSettlementMode} onChange={e => setRequireSettlementMode(e.target.checked)} /> Require Universal Router {funding === 'privy' ? 'direct' : 'depositAddress'} settlement</label>
      <label className="ui-label">Receive on {route.to.chain}<select className="ui-select" value={recipient} onChange={e => { setRecipient(e.target.value); }}>
        {initialRecipient.toLowerCase() !== wallet.toLowerCase() && initialRecipient.toLowerCase() !== testSafe.toLowerCase() && <option value={initialRecipient}>Selected recipient · {initialRecipient}</option>}
        {wallet && <option value={wallet}>My Privy wallet · {wallet}</option>}
        {testSafe && wallet.toLowerCase() !== testSafe.toLowerCase() && <option value={testSafe}>Test Safe · {testSafe}</option>}
      </select></label>
    </fieldset>
    <button className="ui-btn-secondary" disabled={busy || !raw || raw === '0'} onClick={() => void getQuote()}>Get quote</button>
    {quote && <><p>You receive {quote.credit} {route.to.symbol} on {route.to.chain}.</p>
      <p className="break-all">Quote {quote.quoteId} · {expired ? 'Expired' : 'Valid until ' + new Date(quote.expires).toLocaleTimeString()}</p>
      {'depositAddress' in quote ? (!expired && <div>
        <p>Send {amount} {route.from.symbol} on {route.from.chain} to this deposit address:</p>
        <code className="break-all select-all">{quote.depositAddress}</code>
      </div>) : hash ? <p className="break-all" role="status">Origin transaction submitted: {hash}</p>
        : <button className="ui-btn-primary" disabled={busy || expired} onClick={() => void submit()}>Submit {amount} {route.from.symbol} swap</button>}
    </>}
    {error && <p role="alert" className="ui-text-error">{error}</p>}
  </section>
}

export default function PreviewBridgeSwap() {
  const { client } = useSmartWallets()
  const wallet = client?.account.address ?? ''
  return wallet || testSafe ? <SwapForm key={wallet} wallet={wallet} /> : <p role="status">Connect your Privy EVM smart wallet to swap.</p>
}
