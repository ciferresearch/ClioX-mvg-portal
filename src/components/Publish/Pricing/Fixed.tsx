import { ReactElement } from 'react'
import FormHelp from '@shared/FormInput/Help'
import Price from './Price'
import Fees from './Fees'
import stylesIndex from './index.module.css'
import { useFormikContext } from 'formik'
import { FormPublishData } from '../_types'
import { OCEAN_DISPLAY_SYMBOL } from '@utils/tokenDisplay'

export default function Fixed({
  approvedBaseTokens,
  content,
  isOpSepolia
}: {
  approvedBaseTokens: TokenInfo[]
  content: any
  isOpSepolia?: boolean
}): ReactElement {
  const { values } = useFormikContext<FormPublishData>()
  return (
    <>
      <FormHelp>
        {isOpSepolia
          ? `Set a fixed price in ${OCEAN_DISPLAY_SYMBOL} for one datatoken.`
          : content.info}
      </FormHelp>

      <h4 className={stylesIndex.title}>Price</h4>

      <Price approvedBaseTokens={approvedBaseTokens} />
      {isOpSepolia ? (
        <FormHelp>
          Buyers can order this asset from Paid compute. AgrospAI quotes the
          compute fee separately.
        </FormHelp>
      ) : (
        <Fees tooltips={content.tooltips} assetPrice={values.pricing.price} />
      )}
    </>
  )
}
