import { ReactElement, useCallback, useEffect, useRef, useState } from 'react'
import type { Asset, FileInfo } from '@oceanprotocol/lib'
import { Signer } from 'ethers'
import { useNetwork } from 'wagmi'
import { Formik } from 'formik'
import { toast } from 'react-toastify'
import Price from '@shared/Price'
import FileIcon from '@shared/FileIcon'
import Alert from '@shared/atoms/Alert'
import SuccessConfetti from '@shared/SuccessConfetti'
import type { AssetSelectionAsset } from '@shared/FormInput/InputElement/AssetSelection'
import { getOceanNodeAlgorithms } from '@utils/aquarius'
import { transformAssetToAssetSelection } from '@utils/assetConvertor'
import { getServiceByName, isAddressWhitelisted } from '@utils/ddo'
import {
  OP_SEPOLIA,
  getNodeEnvironments,
  prepareNodeCompute,
  startNodeCompute,
  NodeComputePlan
} from '@utils/nodeCompute'
import {
  NodeRoomCard,
  nodeRoomCards,
  trustsNodeAlgorithm
} from '@utils/nodeComputeSelection'
import {
  NodePaidComputeQuote,
  ensurePrice,
  orderNodePaidAsset,
  prepareNodePaidCompute,
  startNodePaidCompute
} from '@utils/nodePaidCompute'
import AlgorithmDatasetsListForCompute from '../Compute/AlgorithmDatasetsListForCompute'
import WhitelistIndicator from '../Compute/WhitelistIndicator'
import {
  ComputeDatasetForm,
  getComputeValidationSchema,
  getInitialValues
} from '../Compute/_constants'
import { parseConsumerParameterValues } from '../ConsumerParameters'
import styles from '../Compute/index.module.css'
import FormNodeCompute from './FormNodeCompute'
import NodeHistory from './NodeHistory'

export default function NodeCompute({
  asset,
  signer,
  accountId,
  walletSigner,
  walletAccountId,
  file,
  fileIsLoading,
  isAccountIdWhitelisted,
  dtBalance
}: {
  asset: AssetExtended
  signer: Signer
  accountId: string
  walletSigner?: Signer
  walletAccountId?: string
  file: FileInfo
  fileIsLoading: boolean
  isAccountIdWhitelisted: boolean
  dtBalance: string
}): ReactElement {
  const { chain } = useNetwork()
  const isDataset = asset.metadata.type === 'dataset'
  const [cards, setCards] = useState<NodeRoomCard[]>()
  const [cardId, setCardId] = useState('')
  const preferredMode = asset.stats?.price?.value > 0 ? 'paid' : 'free'
  const card =
    cards?.find((c) => c.id === cardId) ||
    cards?.find((c) => c.mode === preferredMode) ||
    cards?.[0]
  const paid = card?.mode === 'paid'
  const account = paid ? walletAccountId : accountId
  const activeSigner = paid ? walletSigner : signer
  const whitelisted =
    paid && account !== accountId
      ? isAddressWhitelisted(asset, account)
      : isAccountIdWhitelisted
  const [list, setList] = useState<{
    account: string
    assets: Asset[]
    options: AssetSelectionAsset[]
  }>()
  const options = list?.account === account ? list?.options : undefined
  const [algorithmId, setAlgorithmId] = useState('')
  const option =
    options?.find((a) => a.did === algorithmId) ||
    (options?.length === 1 && options[0].isAccountIdWhitelisted
      ? options[0]
      : undefined)
  const algorithm = list?.assets.find((a) => a.id === option?.did)
  const [revision, setRevision] = useState(0)
  const [step, setStep] = useState('')
  const submitting = useRef(false)
  const onChain = chain?.id === OP_SEPOLIA

  useEffect(() => {
    if (!isDataset) return
    let active = true
    getNodeEnvironments()
      .then((rooms) => {
        if (active) setCards(rooms.flatMap(nodeRoomCards))
      })
      .catch((error) => {
        if (active) {
          setCards([])
          toast.error(error.message)
        }
      })
    return () => {
      active = false
    }
  }, [isDataset])

  useEffect(() => {
    if (!isDataset) return
    let active = true
    async function loadAlgorithms() {
      const service = getServiceByName(asset, 'compute')
      const assets = (await getOceanNodeAlgorithms()).filter((algo) =>
        trustsNodeAlgorithm(asset, algo)
      )
      const options = await transformAssetToAssetSelection(
        service.serviceEndpoint,
        assets,
        account,
        service.compute?.publisherTrustedAlgorithms
      )
      if (active) setList({ account, assets, options })
    }
    loadAlgorithms().catch((error) => {
      if (active) {
        setList({ account, assets: [], options: [] })
        toast.error(error.message)
      }
    })
    return () => {
      active = false
    }
  }, [asset, account, isDataset])

  const requestQuote = useCallback(
    () =>
      prepareNodePaidCompute(
        asset.id,
        algorithm.id,
        card.roomId,
        card.duration,
        walletSigner
      ),
    [asset.id, algorithm, card, walletSigner]
  )
  const [preview, setPreview] = useState<{
    request: typeof requestQuote
    quote?: NodePaidComputeQuote
  }>()
  const [quoteRevision, refreshQuote] = useState(0)
  const needsQuote =
    paid && !!algorithm && !!account && !!walletSigner && onChain
  useEffect(() => {
    let active = true
    setPreview(undefined)
    if (needsQuote)
      requestQuote()
        .then((quote) => {
          if (active) setPreview({ request: requestQuote, quote })
        })
        .catch((error) => {
          if (active) {
            setPreview({ request: requestQuote })
            toast.error(error.message)
          }
        })
    return () => {
      active = false
    }
  }, [requestQuote, needsQuote, quoteRevision])
  const quote =
    needsQuote && preview?.request === requestQuote ? preview.quote : undefined
  const retryQuote = needsQuote && preview?.request === requestQuote && !quote
  const loadingQuote = needsQuote && !quote && !retryQuote
  const disabled =
    !card ||
    !option?.isAccountIdWhitelisted ||
    !activeSigner ||
    !account ||
    !onChain ||
    !whitelisted ||
    (paid && !quote && !retryQuote)

  async function submit(values: ComputeDatasetForm) {
    if (
      submitting.current ||
      disabled ||
      values.computeEnv !== card.id ||
      values.algorithm !== algorithm.id
    )
      return
    if (retryQuote) {
      refreshQuote((n) => n + 1)
      return
    }
    submitting.current = true
    setStep('Checking compute assets…')
    function withParameters(plan: NodeComputePlan) {
      return {
        ...plan,
        datasets: plan.datasets.map((input) => ({
          ...input,
          userdata: parseConsumerParameterValues(
            values.dataServiceParams,
            asset.services[0].consumerParameters
          )
        })),
        algorithm: {
          ...plan.algorithm,
          userdata: parseConsumerParameterValues(
            values.algoServiceParams,
            algorithm.services[0].consumerParameters
          ),
          algocustomdata: parseConsumerParameterValues(
            values.algoParams,
            algorithm.metadata.algorithm?.consumerParameters
          )
        }
      }
    }
    try {
      let job
      if (paid) {
        let fresh = await requestQuote()
        ensurePrice(quote, fresh)
        const fixed = fresh.orders.filter(
          (order) => order.purchase?.type === 'fixed'
        )
        for (const order of fixed)
          await orderNodePaidAsset(
            fresh,
            order.input.documentId,
            walletSigner,
            setStep
          )
        if (fixed.length) {
          fresh = await requestQuote()
          ensurePrice(quote, fresh)
        }
        job = await startNodePaidCompute(
          { ...fresh, plan: withParameters(fresh.plan) },
          walletSigner,
          setStep
        )
      } else {
        const plan = await prepareNodeCompute(
          asset.id,
          algorithm.id,
          card.roomId,
          card.duration
        )
        setStep('Confirm the compute request signature in your wallet.')
        job = await startNodeCompute(withParameters(plan), signer)
      }
      try {
        localStorage.setItem(
          'cliox-op-compute:' + account.toLowerCase(),
          job.jobId
        )
      } catch {
        /* Storage is optional for job history. */
      }
      setRevision((n) => n + 1)
    } catch (error) {
      toast.error(error.message)
    } finally {
      if (paid) refreshQuote((n) => n + 1)
      submitting.current = false
      setStep('')
    }
  }

  return (
    <>
      <div className={styles.info}>
        <FileIcon
          file={file}
          isAccountWhitelisted={whitelisted}
          isLoading={fileIsLoading}
          small
        />
        <Price price={asset.stats?.price} size="large" />
      </div>
      {isDataset ? (
        <Formik
          initialValues={getInitialValues(asset, algorithm, card)}
          validateOnMount
          enableReinitialize
          validationSchema={getComputeValidationSchema(
            asset.services[0].consumerParameters,
            algorithm?.services[0].consumerParameters,
            algorithm?.metadata?.algorithm?.consumerParameters
          )}
          onSubmit={submit}
        >
          <FormNodeCompute
            asset={asset}
            algorithm={algorithm}
            cards={cards}
            card={card}
            options={options}
            onAlgorithm={setAlgorithmId}
            onRoom={setCardId}
            account={account}
            dtBalance={dtBalance}
            onChain={onChain}
            disabled={disabled}
            retryQuote={retryQuote}
            loadingQuote={loadingQuote}
            step={step}
            quote={quote}
          />
        </Formik>
      ) : (
        <>
          {asset.services[0].type === 'compute' && (
            <Alert
              state="info"
              text="This algorithm has been set to private by the publisher and can't be downloaded. You can run it against any allowed datasets though!"
            />
          )}
          <AlgorithmDatasetsListForCompute
            algorithmDid={asset.id}
            asset={asset}
          />
        </>
      )}
      <footer className={styles.feedback}>
        {revision > 0 && (
          <SuccessConfetti success="Your job started successfully! Watch the progress below or on your profile." />
        )}
      </footer>
      {account && (
        <>
          <WhitelistIndicator
            accountId={account}
            isAccountIdWhitelisted={whitelisted}
          />
          <NodeHistory
            key={account}
            account={account}
            assetId={asset.id}
            revision={revision}
          />
        </>
      )}
    </>
  )
}
