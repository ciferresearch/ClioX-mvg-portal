import { ReactElement, useEffect, useState } from 'react'
import styles from './AlgorithmDatasetsListForCompute.module.css'
import {
  getAlgorithmDatasetsForCompute,
  getOceanNodeAssets
} from '@utils/aquarius'
import { AssetSelectionAsset } from '@shared/FormInput/InputElement/AssetSelection'
import AssetComputeList from './AssetComputeList'
import { useCancelToken } from '@hooks/useCancelToken'
import { getServiceByName } from '@utils/ddo'
import { OP_SEPOLIA } from '@utils/nodeCompute'
import { trustsNodeAlgorithm } from '@utils/nodeComputeSelection'
import { transformAssetToAssetSelection } from '@utils/assetConvertor'
import { toast } from 'react-toastify'
import { useAccount } from 'wagmi'

export default function AlgorithmDatasetsListForCompute({
  asset,
  algorithmDid
}: {
  asset: AssetExtended
  algorithmDid: string
}): ReactElement {
  const { address: accountId } = useAccount()
  const newCancelToken = useCancelToken()
  const [datasetsForCompute, setDatasetsForCompute] =
    useState<AssetSelectionAsset[]>()

  useEffect(() => {
    if (!asset || (asset.chainId !== OP_SEPOLIA && !asset.accessDetails?.type))
      return
    let active = true
    setDatasetsForCompute(undefined)

    async function getDatasetsAllowedForCompute() {
      const isCompute = Boolean(getServiceByName(asset, 'compute'))
      const datasetComputeService = getServiceByName(
        asset,
        isCompute ? 'compute' : 'access'
      )
      const datasets =
        asset.chainId === OP_SEPOLIA
          ? await transformAssetToAssetSelection(
              datasetComputeService.serviceEndpoint,
              (
                await getOceanNodeAssets(newCancelToken(), [OP_SEPOLIA])
              ).filter(
                (dataset) =>
                  dataset.chainId === OP_SEPOLIA &&
                  dataset.metadata.type === 'dataset' &&
                  !dataset.purgatory?.state &&
                  trustsNodeAlgorithm(dataset, asset)
              ),
              accountId
            )
          : await getAlgorithmDatasetsForCompute(
              algorithmDid,
              datasetComputeService?.serviceEndpoint,
              accountId,
              asset?.chainId,
              newCancelToken()
            )
      if (active) setDatasetsForCompute(datasets)
    }
    if (asset.metadata.type === 'algorithm')
      getDatasetsAllowedForCompute().catch((error) => {
        if (active) {
          setDatasetsForCompute([])
          toast.error(error.message)
        }
      })
    return () => {
      active = false
    }
  }, [accountId, asset, algorithmDid, newCancelToken])

  return (
    <div className={styles.datasetsContainer}>
      <h3 className={styles.text}>Datasets algorithm is allowed to run on</h3>
      <AssetComputeList assets={datasetsForCompute} />
    </div>
  )
}
