import { decodeFunctionData, erc20Abi, formatUnits, isAddress, isHex, zeroAddress } from 'viem'
import { quoteHeaders } from '../../preview'
import type { walletSwapRoutes as routes } from '../BridgeCatalog/catalog'
import { asRecord, parseResponseBody, readString } from '../Ramp/rampApi'
import type { SwapQuoteResponse } from './useSwap'

export async function prepare(route: typeof routes[number], amount: string, sender: string, recipient: string, depositOnly: boolean, requireSettlementMode = false) {
  const { from, to } = route
  const search = new URLSearchParams({ originChain: from.chain, tokenIn: from.token, amountIn: amount,
    destinationChain: to.chain, tokenOut: to.token, originAddress: sender, destinationAddress: recipient, preferredProvider: 'pods' })
  const mode = depositOnly ? 'depositAddress' : 'direct'
  if (requireSettlementMode) search.set('settlementMode', mode)
  const res = await fetch('/v2/swap/quote?' + search.toString(), { headers: quoteHeaders, cache: 'no-store', signal: AbortSignal.timeout(60000) })
  const body = await parseResponseBody(res)
  if (!res.ok) throw Error(readString(asRecord(asRecord(body)?.error)?.message) ?? 'Quote failed (HTTP ' + String(res.status) + ')')
  const { quote, chainId, transactionData } = body as SwapQuoteResponse
  if (requireSettlementMode && quote?.settlementMode !== mode) throw Error('The API did not confirm the requested settlement mode.')
  if (quote.originChain !== from.chain || quote.destinationChain !== to.chain || quote.tokenIn.contract.toLowerCase() !== from.token.toLowerCase()
    || quote.tokenOut.contract.toLowerCase() !== to.token.toLowerCase() || quote.tokenIn.amount !== amount || !quote.quoteId
    || readString(quote.originAddress)?.toLowerCase() !== sender.toLowerCase() || readString(quote.destinationAddress)?.toLowerCase() !== recipient.toLowerCase()
    || !['pods', 'deframe'].includes(quote.provider) || BigInt(quote.tokenOut.amount) <= 0n || Number(chainId) !== from.id) throw Error('The API did not return the selected bridge swap.')
  const expires = Number(quote.deadline) * 1000
  if (!Number.isFinite(expires) || expires <= Date.now()) throw Error('Quote expired. Get a fresh quote.')
  const common = { quoteId: quote.quoteId, expires, credit: formatUnits(BigInt(quote.tokenOut.amount), quote.tokenOut.decimals) }
  if (depositOnly) {
    // The tracked transaction may pay a different address from a plain token deposit.
    const address = asRecord(body)?.depositAddress
    if (typeof address !== 'string' || !isAddress(address) ||
      [zeroAddress, sender, recipient, from.token, to.token].some(value => value.toLowerCase() === address.toLowerCase())) {
      throw Error('No valid deposit address was returned for this quote.')
    }
    return { ...common, depositAddress: address }
  }
  if (!Array.isArray(transactionData) || !transactionData.length) throw Error('The API did not return funding transactions.')
  const calls = transactionData.map(tx => {
    if (Number(tx.chainId) !== from.id || !isAddress(tx.to) || !isHex(tx.data) || BigInt(tx.value) !== 0n) throw Error('Unexpected origin transaction in quote.')
    return { to: tx.to, data: tx.data, value: 0n }
  })
  const transfer = decodeFunctionData({ abi: erc20Abi, data: calls[0].data })
  if (calls[0].to.toLowerCase() !== from.token.toLowerCase() || transfer.functionName !== 'transfer'
    || transfer.args[1] !== BigInt(amount)) throw Error('Funding transfer does not match the quoted token and amount.')
  return { ...common, calls }
}
