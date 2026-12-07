import { ReactElement, useCallback, useEffect, useState } from 'react'
import { Field, Form, FormikContextType, useFormikContext } from 'formik'
import Input from '@shared/FormInput'
import { AssetSelectionAsset } from '@shared/FormInput/InputElement/AssetSelection'
import stylesIndex from './index.module.css'
import {
  generateBaseQuery,
  getFilterTerm,
  getOceanNodeAlgorithms,
  queryMetadata
} from '@utils/aquarius'
import { useAsset } from '@context/Asset'
import { PublisherTrustedAlgorithm } from '@oceanprotocol/lib'
import FormActions from './FormActions'
import { useCancelToken } from '@hooks/useCancelToken'
import { SortTermOptions } from '../../../@types/aquarius/SearchQuery'
import { getServiceByName } from '@utils/ddo'
import { transformAssetToAssetSelection } from '@utils/assetConvertor'
import { ComputeEditForm } from './_types'
import content from '../../../../content/pages/editComputeDataset.json'
import { getFieldContent } from '@utils/form'
import { useAccount } from 'wagmi'
import { CLIOX_NODE_CHAIN_ID } from '@utils/oceanNode'

export default function FormEditComputeDataset(): ReactElement {
  const { asset } = useAsset()
  const { address: accountId } = useAccount()
  const { values }: FormikContextType<ComputeEditForm> = useFormikContext()
  const newCancelToken = useCancelToken()

  const [allAlgorithms, setAllAlgorithms] = useState<AssetSelectionAsset[]>()
  const [loadError, setLoadError] = useState(false)

  const getAlgorithmList = useCallback(
    async (
      publisherTrustedAlgorithms: PublisherTrustedAlgorithm[]
    ): Promise<AssetSelectionAsset[]> => {
      const baseParams = {
        chainIds: [asset.chainId],
        sort: { sortBy: SortTermOptions.Created },
        filters: [getFilterTerm('metadata.type', 'algorithm')]
      } as BaseQueryParams

      const cancelToken = newCancelToken()
      const algorithms =
        asset.chainId === CLIOX_NODE_CHAIN_ID
          ? await getOceanNodeAlgorithms(cancelToken)
          : (await queryMetadata(generateBaseQuery(baseParams), cancelToken))
              ?.results
      const datasetComputeService = getServiceByName(asset, 'compute')
      if (!algorithms || !datasetComputeService?.serviceEndpoint)
        throw new Error('Could not load the eligible algorithms.')
      const algorithmSelectionList = await transformAssetToAssetSelection(
        datasetComputeService.serviceEndpoint,
        algorithms,
        accountId,
        publisherTrustedAlgorithms
      )
      return algorithmSelectionList
    },
    [accountId, asset, newCancelToken]
  )

  useEffect(() => {
    if (!asset) return

    let active = true
    setAllAlgorithms(undefined)
    setLoadError(false)
    const publisherTrustedAlgorithms = getServiceByName(asset, 'compute')
      ?.compute?.publisherTrustedAlgorithms

    getAlgorithmList(publisherTrustedAlgorithms)
      .then((algorithms) => {
        if (active) setAllAlgorithms(algorithms)
      })
      .catch(() => {
        if (active) setLoadError(true)
      })
    return () => {
      active = false
    }
  }, [asset, getAlgorithmList])

  return (
    <Form>
      <header className={stylesIndex.headerForm}>
        <h3 className={stylesIndex.titleForm}>{content.form.title}</h3>
        <p className={stylesIndex.descriptionForm}>
          {content.form.description}
        </p>
      </header>

      {loadError ? (
        <p role="alert">
          Could not load algorithms. Reload this page before editing compute
          permissions.
        </p>
      ) : (
        <Field
          {...getFieldContent('publisherTrustedAlgorithms', content.form.data)}
          component={Input}
          name="publisherTrustedAlgorithms"
          options={allAlgorithms}
          disabled={values.allowAllPublishedAlgorithms}
        />
      )}

      <Field
        {...getFieldContent('allowAllPublishedAlgorithms', content.form.data)}
        component={Input}
        name="allowAllPublishedAlgorithms"
        options={
          getFieldContent('allowAllPublishedAlgorithms', content.form.data)
            .options
        }
      />

      <FormActions disableSubmit={loadError || !allAlgorithms} />
    </Form>
  )
}
