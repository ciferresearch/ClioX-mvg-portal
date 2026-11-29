import { BigNumber, Contract, Signer, providers } from 'ethers'

const tokenAbi = [
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address owner,address spender) view returns (uint256)',
  'function approve(address spender,uint256 amount) returns (bool)'
]

export function nodeToken(address: string, signer: Signer) {
  return new Contract(address, tokenAbi, signer)
}

export async function waitForNodeTransaction(
  tx: providers.TransactionResponse,
  saveHash?: (hash?: string) => void
): Promise<string> {
  saveHash?.(tx.hash)
  try {
    const receipt = await tx.wait()
    if (receipt.status !== 1) throw new Error('Payment transaction reverted.')
    return receipt.transactionHash
  } catch (error) {
    if (error.code === 'TRANSACTION_REPLACED' && error.cancelled) saveHash?.()
    if (
      error.code !== 'TRANSACTION_REPLACED' ||
      error.cancelled ||
      error.receipt?.status !== 1
    )
      throw error

    saveHash?.(error.receipt.transactionHash)
    return error.receipt.transactionHash
  }
}

export async function approveNodeToken(
  address: string,
  amount: BigNumber,
  owner: string,
  spender: string,
  signer: Signer
): Promise<void> {
  const token = nodeToken(address, signer)
  if ((await token.allowance(owner, spender)).lt(amount))
    await waitForNodeTransaction(await token.approve(spender, amount))
}
