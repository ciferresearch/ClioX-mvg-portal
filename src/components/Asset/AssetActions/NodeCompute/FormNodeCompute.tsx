import type { Asset } from '@oceanprotocol/lib'
import { Field, Form, useFormikContext } from 'formik'
import Decimal from 'decimal.js'
import Input from '@shared/FormInput'
import type { AssetSelectionAsset } from '@shared/FormInput/InputElement/AssetSelection'
import { useMarketMetadata } from '@context/MarketMetadata'
import { secondsToString } from '@utils/ddo'
import type { NodePaidComputeQuote } from '@utils/nodePaidCompute'
import type { NodeRoomCard } from '@utils/nodeComputeSelection'
import content from '../../../../../content/pages/startComputeDataset.json'
import ButtonBuy from '../ButtonBuy'
import ConsumerParameters from '../ConsumerParameters'
import TermsAndConditionsCheckbox from '../TermsAndConditionsCheckbox'
import PriceOutput from '../Compute/PriceOutput'
import { ComputeDatasetForm } from '../Compute/_constants'
import styles from '../Compute/FormComputeDataset.module.css'

export default function FormNodeCompute({
  asset,
  algorithm,
  cards,
  card,
  options,
  onAlgorithm,
  onRoom,
  account,
  dtBalance,
  onChain,
  disabled,
  loadingQuote,
  retryQuote,
  step,
  quote
}: {
  asset: AssetExtended
  algorithm: Asset
  cards: NodeRoomCard[]
  card: NodeRoomCard
  options: AssetSelectionAsset[]
  onAlgorithm: (did: string) => void
  onRoom: (id: string) => void
  account: string
  dtBalance: string
  onChain: boolean
  disabled: boolean
  loadingQuote: boolean
  retryQuote: boolean
  step: string
  quote: NodePaidComputeQuote
}) {
  const { values, isValid, isSubmitting } =
    useFormikContext<ComputeDatasetForm>()
  const { appConfig } = useMarketMetadata()
  const busy = isSubmitting || !!step
  const charges = quote?.charges || []
  const priceFor = (asset: Asset) =>
    charges.find((c) => c.assetDid === asset?.id && !!asset)
  const datasetPrice = priceFor(asset)
  const algorithmPrice = priceFor(algorithm)
  const fee = charges.find(
    (c) => !c.assetDid && c.label === 'Maximum compute fee'
  )
  const symbol =
    datasetPrice?.symbol ||
    asset.stats?.price?.tokenSymbol ||
    appConfig.defaultTokenSymbol
  const sums = new Map<string, Decimal>()
  for (const charge of charges.filter((c) => c.assetDid || c === fee))
    sums.set(
      charge.symbol,
      (sums.get(charge.symbol) || new Decimal(0)).plus(charge.amount)
    )
  const free = card?.mode === 'free'
  const totalPrices = !algorithm
    ? []
    : free
    ? [{ symbol, value: '0' }]
    : quote
    ? [...sums].map(([symbol, value]) => ({ symbol, value: value.toString() }))
    : undefined
  const assetTimeout = secondsToString(asset.services[0].timeout)
  const previous = !!quote?.orders[0]?.validOrder && !datasetPrice
  const previousAlgo = !!quote?.orders[1]?.validOrder && !algorithmPrice
  return (
    <Form className={styles.form}>
      {content.form.data.map((field: FormFieldContent) => (
        <Field
          key={field.name}
          {...field}
          component={Input}
          disabled={busy}
          options={field.name === 'algorithm' ? options : cards}
          accountId={account}
          selected={values[field.name] || ''}
          onChange={(e) => {
            if (!busy)
              (field.name === 'algorithm' ? onAlgorithm : onRoom)(
                e.target.value
              )
          }}
        />
      ))}
      {algorithm && (
        <ConsumerParameters
          asset={asset}
          selectedAlgorithmAsset={algorithm}
          isLoading={busy}
        />
      )}
      <PriceOutput
        hasPreviousOrder={previous}
        hasDatatoken={false}
        symbol={symbol}
        assetTimeout={assetTimeout}
        hasPreviousOrderSelectedComputeAsset={previousAlgo}
        hasDatatokenSelectedComputeAsset={false}
        algorithmConsumeDetails={undefined}
        algorithmSymbol={
          algorithmPrice?.symbol ||
          algorithm?.stats?.price?.tokenSymbol ||
          symbol
        }
        selectedComputeAssetTimeout={secondsToString(
          algorithm?.services[0]?.timeout
        )}
        datasetOrderPrice={datasetPrice?.amount || '0'}
        algoOrderPrice={algorithmPrice?.amount || '0'}
        providerFeeAmount={fee?.amount || '0'}
        providerFeesSymbol={fee?.symbol || symbol}
        validUntil={String(card?.duration)}
        totalPrices={totalPrices}
      />
      <ButtonBuy
        action="compute"
        type="submit"
        disabled={
          busy ||
          disabled ||
          !isValid ||
          !values.assetTermsAndConditions ||
          !values.portalTermsAndConditions
        }
        hasPreviousOrder={previous}
        hasPreviousOrderSelectedComputeAsset={previousAlgo}
        hasDatatoken={false}
        btSymbol={symbol}
        dtSymbol={asset.datatokens?.[0]?.symbol}
        dtBalance={dtBalance}
        assetType={asset.metadata.type}
        assetTimeout={assetTimeout}
        dtSymbolSelectedComputeAsset={algorithm?.datatokens?.[0]?.symbol}
        selectedComputeAssetType="algorithm"
        isConsumable
        consumableFeedback=""
        isBalanceSufficient
        isLoading={busy || loadingQuote}
        retry={retryQuote}
        stepText={
          step || (loadingQuote ? 'Requesting the compute quote…' : undefined)
        }
        priceType={asset.stats?.price?.value === 0 ? 'free' : 'fixed'}
        algorithmPriceType={
          algorithm?.stats?.price?.value === 0 ? 'free' : 'fixed'
        }
        isAlgorithmConsumable={!!algorithm}
        isSupportedOceanNetwork={onChain}
        isAccountConnected={!!account}
        hasProviderFee={Number(fee?.amount) > 0}
      />
      <TermsAndConditionsCheckbox
        {...content.form.portalTermsAndConditions}
        licenses={[appConfig.defaultTermsAndConditionsUrl]}
        disabled={busy}
      />
      <TermsAndConditionsCheckbox
        {...content.form.assetTermsAndConditions}
        licenses={[asset.metadata.license || '']}
        disabled={busy}
      />
    </Form>
  )
}
