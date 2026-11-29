import {
  downloadFileBrowser,
  getErrorMessage,
  LoggerInstance,
  Provider
} from '@oceanprotocol/lib'
import { ReactElement, useEffect, useState } from 'react'
import { ListItem } from '@shared/atoms/Lists'
import Button from '@shared/atoms/Button'
import styles from './Results.module.css'
import FormHelp from '@shared/FormInput/Help'
import content from '../../../../../content/pages/history.json'
import { useCancelToken } from '@hooks/useCancelToken'
import { getAsset } from '@utils/aquarius'
import { useAccount, useSigner } from 'wagmi'
import { toast } from 'react-toastify'
import { prettySize } from '@components/@shared/FormInput/InputElement/FilesInput/utils'
import { useAutomation } from '../../../../@context/Automation/AutomationProvider'
import {
  getNodeJob,
  getNodeResult,
  isNodeJobTerminal,
  NodeJob
} from '@utils/nodeCompute'

export default function Results({
  job
}: {
  job: ComputeJobMetaData
}): ReactElement {
  const { address: accountId } = useAccount()
  const { autoWallet } = useAutomation()
  const { data: signer } = useSigner()

  const [datasetProvider, setDatasetProvider] = useState<string>()
  const [resultLookup, setResultLookup] = useState<{
    jobId: string
    results?: NodeJob['results']
    failed?: boolean
  }>()
  const newCancelToken = useCancelToken()

  const isFinished = job.isOceanNodeJob
    ? isNodeJobTerminal(job) || job.results?.length > 0
    : job.dateFinished !== null
  const lookupNeeded = job.isOceanNodeJob && isFinished && !job.results?.length
  const lookup = resultLookup?.jobId === job.jobId ? resultLookup : undefined
  const results = lookupNeeded ? lookup?.results || [] : job.results || []

  useEffect(() => {
    if (!lookupNeeded) return
    let active = true
    getNodeJob(job.jobId)
      .then(({ results }) => {
        if (active) setResultLookup({ jobId: job.jobId, results })
      })
      .catch(() => {
        if (active) setResultLookup({ jobId: job.jobId, failed: true })
      })
    return () => {
      active = false
    }
  }, [lookupNeeded, job.jobId])

  useEffect(() => {
    async function getAssetMetadata() {
      if (job.isOceanNodeJob) {
        setDatasetProvider(job.providerUrl)
        return
      }
      if (!job.inputDID?.[0]) return
      const ddo = await getAsset(job.inputDID[0], newCancelToken())
      setDatasetProvider(ddo?.services[0]?.serviceEndpoint || job.providerUrl)
    }
    getAssetMetadata()
  }, [job.inputDID, job.isOceanNodeJob, job.providerUrl, newCancelToken])

  function getDownloadButtonValue(type: string, name: string): string {
    let buttonName
    switch (type) {
      case 'output':
        buttonName = `RESULTS (${name})`
        break
      case 'algorithmLog':
        buttonName = 'ALGORITHM LOGS'
        break
      case 'imageLog':
        buttonName = 'IMAGE LOGS'
        break
      case 'configrationLog':
      case 'configurationLog':
        buttonName = 'CONFIGURATION LOGS'
        break
      case 'publishLog':
        buttonName = 'PUBLISH LOGS'
        break
      default:
        buttonName = `RESULTS (${name})`
        break
    }
    return buttonName
  }

  async function downloadResults(resultIndex: number, filename: string) {
    if (!accountId || !job) return

    const signerToUse =
      job.owner.toLowerCase() === autoWallet?.address.toLowerCase()
        ? autoWallet
        : signer

    try {
      if (!signerToUse)
        throw new Error('Connect the wallet that owns this compute job.')
      if (job.isOceanNodeJob) {
        const blob = await getNodeResult(job.jobId, resultIndex, signerToUse)
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = filename
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
        return
      }
      const providerInstance = new Provider()
      const jobResult = await providerInstance.getComputeResultUrl(
        datasetProvider,
        signerToUse,
        job.jobId,
        resultIndex
      )
      await downloadFileBrowser(jobResult)
    } catch (error) {
      const message = getErrorMessage(error.message)
      LoggerInstance.error('[Provider Get c2d results url] Error:', message)
      toast.error(message)
    }
  }

  return (
    <div className={styles.results}>
      <h4 className={styles.title}>Results</h4>
      {!isFinished ? (
        <p>Waiting for results...</p>
      ) : lookupNeeded && !lookup ? (
        <p role="status">Checking the compute node for result files…</p>
      ) : lookupNeeded && lookup?.failed ? (
        <p role="alert">
          Could not check for result files. Reopen the job to try again.
        </p>
      ) : results.length === 0 ? (
        <p>The compute node returned no downloadable files for this job.</p>
      ) : (
        <ul>
          {results.map((jobResult, i) => {
            const index =
              (jobResult as typeof jobResult & { index?: number }).index ?? i
            const filename = jobResult.filename || `${jobResult.type}-${index}`
            return (
              <ListItem key={i}>
                <Button
                  style="text"
                  size="small"
                  className={styles.downloadButton}
                  onClick={() => {
                    downloadResults(index, filename)
                  }}
                  download
                >
                  {`${getDownloadButtonValue(
                    jobResult.type,
                    filename
                  )} - ${prettySize(jobResult.filesize || 0)}`}
                </Button>
              </ListItem>
            )
          })}
        </ul>
      )}
      <FormHelp className={styles.help}>
        {job.isOceanNodeJob
          ? 'Result availability is controlled by the compute node. Download the files you need before they expire.'
          : content.compute.storage}
      </FormHelp>
    </div>
  )
}
