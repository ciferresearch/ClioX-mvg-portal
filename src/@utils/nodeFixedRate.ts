import { BigNumber, Contract, Signer, constants, utils } from 'ethers'
import exchange from '@oceanprotocol/contracts/artifacts/contracts/pools/fixedRate/FixedRateExchange.sol/FixedRateExchange.json'
import { consumeMarketFixedSwapFee } from '../../app.config'
import { getOceanConfig } from './ocean'
import { getNodeAssetPrices, NodeComputeAsset, OP_SEPOLIA } from './nodeCompute'

export const oneNodeDatatoken = utils.parseEther('1')
export const sameNodeAddress = (left?: string, right?: string) =>
  !!left && !!right && left.toLowerCase() === right.toLowerCase()

export interface NodeTokenAmount {
  token: string
  amount: BigNumber
}

export interface NodeFixedRateQuote extends NodeTokenAmount {
  exchangeId: string
  exchangeAddress: string
  swapFee: BigNumber
}

export async function quoteNodeFixedRate(
  asset: NodeComputeAsset,
  datatoken: string,
  swapper: string,
  signer: Signer
): Promise<NodeFixedRateQuote> {
  const exchangeAddress = getOceanConfig(OP_SEPOLIA).fixedRateExchangeAddress
  const listings = getNodeAssetPrices(asset, datatoken).filter(
    (price) =>
      price.type === 'fixedrate' &&
      sameNodeAddress(price.contract, exchangeAddress) &&
      utils.isHexString(price.exchangeId || '', 32)
  )
  const contract = new Contract(exchangeAddress, exchange.abi, signer)
  const swapFee = utils.parseEther(consumeMarketFixedSwapFee).div(100)

  for (const { exchangeId } of listings) {
    const [listing, allowedSwapper] = await Promise.all([
      contract.getExchange(exchangeId),
      contract.getAllowedSwapper(exchangeId)
    ])
    if (
      !listing.active ||
      !sameNodeAddress(listing.datatoken, datatoken) ||
      !listing.dtSupply.gte(oneNodeDatatoken) ||
      (!sameNodeAddress(allowedSwapper, constants.AddressZero) &&
        !sameNodeAddress(allowedSwapper, swapper))
    )
      continue

    const { baseTokenAmount } = await contract.calcBaseInGivenOutDT(
      exchangeId,
      oneNodeDatatoken,
      swapFee
    )
    if (baseTokenAmount.gt(0))
      return {
        exchangeId,
        exchangeAddress,
        swapFee,
        token: listing.baseToken,
        amount: baseTokenAmount
      }
  }

  throw new Error(
    `No active fixed-price listing is available for ${asset.metadata.name}.`
  )
}
