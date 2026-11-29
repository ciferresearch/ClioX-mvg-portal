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
import { TextAnalysisUseCaseData } from '../../@context/UseCases/models/TextAnalysis.model'
import { useCancelToken } from '../../@hooks/useCancelToken'
import { useUseCaseComputeJobs } from '@hooks/useUseCaseComputeJobs'
import { getVisualizationResults } from '../@shared/VizHub/computeResults'
import Accordion from '../@shared/Accordion'
import Button from '../@shared/atoms/Button'
import ComputeJobs, { GetCustomActions } from '../Profile/History/ComputeJobs'
import styles from './JobList.module.css'
import {
  TEXT_ANALYSIS_ALGO_DIDS,
  TEXT_ANALYSIS_DATASET_DIDS
} from './_constants'

export default function JobList(props: {
  setTextAnalysisData: (textAnalysisData: TextAnalysisUseCaseData[]) => void
}): ReactElement {
  const { data: signer } = useSigner()
  const { autoWallet } = useAutomation()
  const { jobs, isLoadingJobs, historyError, refetchJobs } =
    useUseCaseComputeJobs(TEXT_ANALYSIS_ALGO_DIDS, TEXT_ANALYSIS_DATASET_DIDS)
  const [isAddingJob, setIsAddingJob] = useState(false)
  const newCancelToken = useCancelToken()

  const { setTextAnalysisData } = props

  const { textAnalysisList, clearTextAnalysis, createOrUpdateTextAnalysis } =
    useUseCases()

  const [activeJobId, setActiveJobId] = useState<string>(
    typeof window !== 'undefined'
      ? sessionStorage.getItem('textAnalysis.activeJobId') || ''
      : ''
  )

  useEffect(() => {
    if (!textAnalysisList) {
      setTextAnalysisData([])
      return
    }

    if (activeJobId) {
      const row = textAnalysisList.find((r) => r.job.jobId === activeJobId)
      if (row) {
        setTextAnalysisData([row])
        return
      }
    }

    setTextAnalysisData([])
  }, [textAnalysisList, activeJobId, setTextAnalysisData])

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
        await clearTextAnalysis()
      }

      const newuseCaseData: TextAnalysisUseCaseData = {
        job,
        result: results
      }

      await createOrUpdateTextAnalysis(newuseCaseData)
      setActiveJobId(job.jobId)
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('textAnalysis.activeJobId', job.jobId)
      }
      setTextAnalysisData([newuseCaseData])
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
      await clearTextAnalysis()
      setActiveJobId('')
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('textAnalysis.activeJobId')
      }
      setTextAnalysisData([])
      updateToastSuccess(undefined, 'Removed from visualization')
    }
  }

  const clearData = async () => {
    if (!confirm('All data will be removed from your cache. Proceed?')) return

    await clearTextAnalysis()
    setActiveJobId('')
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('textAnalysis.activeJobId')
    }
    updateToastSuccess(undefined, 'Text Analysis data was cleared.')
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
        <ComputeJobs
          jobs={jobs}
          isLoading={isLoadingJobs}
          refetchJobs={refetchJobs}
          getActions={getCustomActionsPerComputeJob}
          hideDetails
        />

        <div className={styles.actions}>
          <Button
            onClick={() => clearData()}
            disabled={!textAnalysisList?.length}
          >
            Clear Data
          </Button>
        </div>
      </Accordion>
    </div>
  )
}
