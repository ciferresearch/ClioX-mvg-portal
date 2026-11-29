import { LoggerInstance } from '@oceanprotocol/lib'
import { ReactElement, useEffect, useState } from 'react'
import {
  showUploadingToast,
  updateToastError,
  updateToastSuccess
} from '../../@utils/toast'
import { useSigner } from 'wagmi'
import { useAutomation } from '../../@context/Automation/AutomationProvider'
import { useUseCases } from '../../@context/UseCases'
import { CameroonGazetteUseCaseData } from '../../@context/UseCases/models/CameroonGazette.model'
import { useCancelToken } from '../../@hooks/useCancelToken'
import { useUseCaseComputeJobs } from '@hooks/useUseCaseComputeJobs'
import { getVisualizationResults } from '../@shared/VizHub/computeResults'
import Accordion from '../@shared/Accordion'
import Button from '../@shared/atoms/Button'
import ComputeJobs, { GetCustomActions } from '../Profile/History/ComputeJobs'
import styles from './JobList.module.css'
import { CAMEROON_GAZETTE_ALGO_DIDS } from './_constants'

export default function JobList(props: {
  setCameroonGazetteData: (
    cameroonGazetteData: CameroonGazetteUseCaseData[]
  ) => void
}): ReactElement {
  const { data: signer } = useSigner()
  const { autoWallet } = useAutomation()
  const { jobs, isConfigured, isLoadingJobs, historyError, refetchJobs } =
    useUseCaseComputeJobs(CAMEROON_GAZETTE_ALGO_DIDS)
  const [isAddingJob, setIsAddingJob] = useState(false)
  const newCancelToken = useCancelToken()

  const { setCameroonGazetteData } = props

  const {
    cameroonGazetteList,
    clearCameroonGazette,
    createOrUpdateCameroonGazette
  } = useUseCases()

  const [activeJobId, setActiveJobId] = useState<string>(
    typeof window !== 'undefined'
      ? sessionStorage.getItem('cameroonGazette.activeJobId') || ''
      : ''
  )

  useEffect(() => {
    if (!cameroonGazetteList) {
      setCameroonGazetteData([])
      return
    }

    if (activeJobId) {
      const row = cameroonGazetteList.find((r) => r.job.jobId === activeJobId)
      if (row) {
        setCameroonGazetteData([row])
        return
      }
    }

    setCameroonGazetteData([])
  }, [cameroonGazetteList, activeJobId, setCameroonGazetteData])

  const addJobToView = async (job: ComputeJobMetaData) => {
    if (isAddingJob) return
    setIsAddingJob(true)
    const loadingId = showUploadingToast('Adding to visualization…')

    try {
      const signerToUse =
        job.owner.toLowerCase() === autoWallet?.address.toLowerCase()
          ? autoWallet
          : signer
      const results = await getVisualizationResults(
        job,
        signerToUse,
        newCancelToken()
      )

      if (activeJobId && activeJobId !== job.jobId) {
        await clearCameroonGazette()
      }

      const newuseCaseData: CameroonGazetteUseCaseData = {
        job,
        result: results
      }

      await createOrUpdateCameroonGazette(newuseCaseData)
      setActiveJobId(job.jobId)
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('cameroonGazette.activeJobId', job.jobId)
      }
      setCameroonGazetteData([newuseCaseData])
      updateToastSuccess(loadingId, 'Added to visualization')
    } catch (error) {
      LoggerInstance.error(error)
      updateToastError(
        loadingId,
        error instanceof Error
          ? error.message
          : 'Could not add to visualization'
      )
    } finally {
      setIsAddingJob(false)
    }
  }

  const removeJobFromView = async (job: ComputeJobMetaData) => {
    if (activeJobId === job.jobId) {
      // Clear all data from indexedDB
      await clearCameroonGazette()
      setActiveJobId('')
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('cameroonGazette.activeJobId')
      }
      setCameroonGazetteData([])
      updateToastSuccess(undefined, 'Removed from visualization')
    }
  }

  const clearData = async () => {
    if (!confirm('All data will be removed from your cache. Proceed?')) return

    await clearCameroonGazette()
    setActiveJobId('')
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('cameroonGazette.activeJobId')
    }
    setCameroonGazetteData([])
    updateToastSuccess(undefined, 'Cameroon Gazette data was cleared.')
  }

  const getCustomActionsPerComputeJob: GetCustomActions = (
    job: ComputeJobMetaData
  ) => {
    const isActive = activeJobId === job.jobId

    const addAction = {
      label: <span>{isAddingJob ? 'Adding…' : 'Add'}</span>,
      onClick: () => {
        addJobToView(job)
      }
    }

    const removeAction = {
      label: <span>Remove</span>,
      onClick: () => {
        removeJobFromView(job)
      }
    }

    const actionArray = []

    if (isActive) {
      actionArray.push(removeAction)
    } else {
      actionArray.push(addAction)
    }

    return actionArray
  }

  return (
    <div className={styles.accordionWrapper}>
      <Accordion title="Compute Jobs" defaultExpanded>
        {historyError && (
          <p role="alert">
            Could not load all compute jobs. Refresh to try again.
          </p>
        )}
        {isConfigured ? (
          <ComputeJobs
            jobs={jobs}
            isLoading={isLoadingJobs}
            refetchJobs={refetchJobs}
            getActions={getCustomActionsPerComputeJob}
            hideDetails
          />
        ) : (
          <p>
            Cameroon Gazette is waiting for a compute algorithm on OP Sepolia.
          </p>
        )}

        <div className={styles.actions}>
          <Button
            onClick={() => clearData()}
            disabled={!cameroonGazetteList?.length}
          >
            Clear Data
          </Button>
        </div>
      </Accordion>
    </div>
  )
}
