import { useEffect, useState } from 'react'
import { usePrivy, useWallets } from '@privy-io/react-auth'
import { useSmartWallets } from '@privy-io/react-auth/smart-wallets'
import { nativeWallets, testSafe } from '../../preview'
import { readHoldings, type Inventory, type Network } from './walletHoldings'

function BalancesCard({address, network, label}: {address: string; network: Network; label: string}) {
  const [inventory, setInventory] = useState<Inventory>()
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setInventory(undefined)
    void readHoldings(network, address, controller.signal).then(result => {
      if (!controller.signal.aborted) setInventory(result)
    }).catch((e: unknown) => {
      if (!controller.signal.aborted) setInventory({rows: [], notes: [e instanceof Error ? e.message : 'Balance request failed']})
    })
    return () => controller.abort()
  }, [address, network, refresh])
  return <section className="ui-card p-6">
    <div className="flex items-center justify-between gap-4"><h3 className="ui-heading-section">{label}</h3>
      <button className="ui-btn-secondary" disabled={!inventory} onClick={() => setRefresh(r => r + 1)}>Refresh</button></div>
    <p className="my-3 break-all font-mono text-small">{address}</p>
    {!inventory && <p role="status">Loading balances…</p>}
    {inventory?.notes.map(note => <p role="status" key={note}>{note}</p>)}
    {inventory && !inventory.rows.length && !inventory.notes.length && <p>No token balances reported.</p>}
    {inventory && inventory.rows.length > 0 && <table className="w-full text-left"><thead><tr><th>Network</th><th>Token</th><th className="text-right">Balance</th></tr></thead>
      <tbody>{[...inventory.rows].sort((a,b) => a.network.localeCompare(b.network) || a.token.localeCompare(b.token)).map(row =>
        <tr key={row.network + ':' + row.asset + ':' + row.token}><td>{row.network}</td><td className="break-all" title={row.asset}>{row.token}</td><td className="break-all text-right font-mono">{row.amount}</td></tr>)}</tbody></table>}
  </section>
}

export default function WalletBalances() {
  const { user } = usePrivy()
  const { wallets } = useWallets()
  const { client } = useSmartWallets()
  const accounts = new Map<string, { address: string; network: Network; labels: Set<string> }>()
  function add(network: Network, address: string | undefined, label: string) {
    if (!address) return
    const key = network + ':' + (network === 'evm' ? address.toLowerCase() : address)
    const account = accounts.get(key) ?? {network, address, labels: new Set<string>()}
    account.labels.add(label)
    accounts.set(key, account)
  }
  add('evm', testSafe, 'Configured Safe')
  add('evm', client?.account.address, 'Privy smart wallet')
  for (const wallet of wallets) add('evm', wallet.address, 'Connected EVM wallet')
  for (const account of user?.linkedAccounts ?? []) {
    if (account.type !== 'wallet') continue
    if (account.chainType === 'ethereum') add('evm', account.address, 'Linked EVM wallet')
    if (account.chainType === 'solana' || account.chainType === 'stellar') add(account.chainType, account.address, 'Linked ' + account.chainType + ' wallet')
  }
  add('solana', nativeWallets.solana, 'Configured Solana wallet')
  add('stellar', nativeWallets.stellar, 'Configured Stellar wallet')
  return <div className="flex flex-col gap-4"><h2 className="ui-heading-section">Wallet balances</h2>
    {!accounts.size && <p>Connect a wallet to see its holdings.</p>}
    {Array.from(accounts, ([key, account]) => <BalancesCard key={key} network={account.network} address={account.address} label={[...account.labels].join(' · ')} />)}
  </div>
}
