import { ReactElement, useEffect } from 'react'
import { useFormikContext } from 'formik'
import Tabs from '@shared/atoms/Tabs'
import { FormPublishData } from '../_types'
import Fixed from './Fixed'
import Free from './Free'
import content from '../../../../content/price.json'
import styles from './index.module.css'
import { useMarketMetadata } from '@context/MarketMetadata'
import { getOceanConfig } from '@utils/ocean'
import { OP_SEPOLIA } from '@utils/nodeCompute'
import { useNetwork } from 'wagmi'

const opSepolia = getOceanConfig(OP_SEPOLIA)
const opSepoliaTokens: TokenInfo[] = opSepolia.oceanTokenAddress
  ? [
      {
        address: opSepolia.oceanTokenAddress,
        symbol: opSepolia.oceanTokenSymbol,
        name: opSepolia.oceanTokenSymbol,
        decimals: 18
      }
    ]
  : []

export default function PricingFields(): ReactElement {
  const { appConfig, approvedBaseTokens } = useMarketMetadata()
  const {
    allowFixedPricing,
    allowFreePricing,
    defaultTokenSymbol,
    chainIdsSupported
  } = appConfig
  const { chain } = useNetwork()
  // The wallet can be disconnected or report a different chain while the
  // publish form is loading. Price the asset for the supported publish chain.
  const publishChain = chainIdsSupported.includes(chain?.id)
    ? chain.id
    : chainIdsSupported[0]
  const isOpSepolia = publishChain === OP_SEPOLIA
  const tokens = isOpSepolia ? opSepoliaTokens : approvedBaseTokens
  const { values, setFieldValue } = useFormikContext<FormPublishData>()
  const { type, baseToken } = values.pricing
  const defaultBaseToken =
    tokens?.find(
      (token) => token.symbol.toLowerCase() === defaultTokenSymbol.toLowerCase()
    ) || tokens?.[0]
  const canPrice = allowFixedPricing === 'true' && !!tokens?.length
  const canPublishFree = allowFreePricing === 'true'

  useEffect(() => {
    if (
      defaultBaseToken &&
      !tokens?.some((token) => token.address === baseToken?.address)
    )
      setFieldValue('pricing.baseToken', defaultBaseToken)
  }, [baseToken?.address, defaultBaseToken, setFieldValue, tokens])

  useEffect(() => {
    if (
      type === 'fixed' &&
      !canPrice &&
      canPublishFree &&
      (isOpSepolia || allowFixedPricing !== 'true')
    ) {
      setFieldValue('pricing.type', 'free')
    } else if (type === 'free' && !canPublishFree && canPrice) {
      setFieldValue('pricing.type', 'fixed')
    }
  }, [
    allowFixedPricing,
    canPrice,
    canPublishFree,
    isOpSepolia,
    setFieldValue,
    type
  ])

  const options = [
    canPrice && {
      type: 'fixed',
      title: content.create.fixed.title,
      content: (
        <Fixed
          approvedBaseTokens={tokens}
          content={content.create.fixed}
          isOpSepolia={isOpSepolia}
        />
      )
    },
    canPublishFree && {
      type: 'free',
      title: content.create.free.title,
      content: <Free content={content.create.free} />
    }
  ].filter((option): option is Exclude<typeof option, false> => !!option)

  if (!options.length)
    return <p>No pricing option is available on this network.</p>

  return (
    <Tabs
      items={options}
      selectedIndex={Math.max(
        0,
        options.findIndex((option) => option.type === type)
      )}
      onIndexSelected={(index) => {
        const nextType = options[index].type
        if (nextType === type) return
        setFieldValue('pricing.type', nextType)
        setFieldValue('pricing.price', 0)
        setFieldValue('pricing.freeAgreement', false)
        setFieldValue('pricing.baseToken', defaultBaseToken)
        if (nextType === 'fixed') setFieldValue('pricing.amountDataToken', 1000)
      }}
      className={styles.pricing}
      showRadio
    />
  )
}
