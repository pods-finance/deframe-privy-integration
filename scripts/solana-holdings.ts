import { Connection, PublicKey } from '@solana/web3.js'
import { formatUnits } from 'viem'

export async function solanaHoldings(address: string) {
  const client = new Connection('https://api.mainnet-beta.solana.com', {commitment: 'confirmed', disableRetryOnRateLimit: true})
  const owner = new PublicKey(address)
  const programs = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb']
  const [lamports, accounts] = await Promise.all([client.getBalance(owner), Promise.all(programs.map(id => client.getParsedTokenAccountsByOwner(owner, {programId: new PublicKey(id)})))])
  if (!Number.isSafeInteger(lamports)) throw Error('SOL balance exceeds the precision of the RPC response.')
  const rows = [{ asset: 'native', amount: formatUnits(BigInt(lamports), 9) }]
  const totals = new Map<string, { amount: bigint; decimals: number }>()
  for (const {value} of accounts) for (const {account} of value) {
    const info = account.data.parsed.info
    totals.set(info.mint, { amount: (totals.get(info.mint)?.amount ?? 0n) + BigInt(info.tokenAmount.amount), decimals: info.tokenAmount.decimals })
  }
  for (const [mint, {amount, decimals}] of totals) {
    rows.push({asset: mint, amount: formatUnits(amount, decimals)})
  }
  return rows.filter(r => r.amount !== '0')
}
