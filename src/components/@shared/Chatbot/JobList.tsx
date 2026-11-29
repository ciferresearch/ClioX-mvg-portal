import { LoggerInstance, ProviderInstance } from '@oceanprotocol/lib'
import { ReactElement, useEffect, useState } from 'react'
import { toast, Id } from 'react-toastify'
import {
  showUploadingToast,
  updateToastError,
  updateToastSuccess
} from '../../../@utils/toast'
import { useSigner } from 'wagmi'
import { useAutomation } from '../../../@context/Automation/AutomationProvider'
import { useCancelToken } from '../../../@hooks/useCancelToken'
import { useUseCases } from '../../../@context/UseCases'
import Accordion from '../../@shared/Accordion'
import Button from '../../@shared/atoms/Button'
import ComputeJobs, {
  GetCustomActions
} from '../../Profile/History/ComputeJobs'
import styles from './JobList.module.css'
import { ChatbotResult } from './_types'
import { chatbotApi, ChatbotUseCaseData } from '../../../@utils/chatbot'

import { getAsset } from '../../../@utils/aquarius'
import { getNodeUseCaseResults } from '@utils/useCaseCompute'
import { useUseCaseComputeJobs } from '@hooks/useUseCaseComputeJobs'

export type AssistantState =
  | 'connecting'
  | 'backend-error'
  | 'uploading'
  | 'processing'
  | 'ready'
  | 'no-knowledge'

export default function JobList(props: {
  algoDidsByChain: Record<number, string | string[]>
  datasetDidsByChain?: Record<number, string[]>
  namespace: string
  setChatbotData: (chatbotData: ChatbotUseCaseData[]) => void
  onStatusChange?: (s: AssistantState) => void
  onForceRefresh?: () => void
}): ReactElement {
  const { jobs, isConfigured, isLoadingJobs, historyError, refetchJobs } =
    useUseCaseComputeJobs(props.algoDidsByChain, props.datasetDidsByChain)
  const { namespace, setChatbotData } = props
  const { data: signer } = useSigner()
  const { autoWallet } = useAutomation()

  // Get IndexedDB operations through useUseCases hook
  const {
    chatbotList,
    createOrUpdateChatbot,
    clearChatbotByNamespace,
    deleteChatbot
  } = useUseCases()

  const [isUploadingKnowledge, setIsUploadingKnowledge] = useState(false)
  const newCancelToken = useCancelToken()

  // Restore data from IndexedDB when component mounts or data changes
  useEffect(() => {
    if (chatbotList) {
      const filtered = chatbotList.filter((row) => row.namespace === namespace)
      setChatbotData(filtered)
    }
  }, [chatbotList, namespace, setChatbotData])

  const addComputeResultToUseCaseDB = async (job: ComputeJobMetaData) => {
    if (isUploadingKnowledge) return

    // Namespace-scoped existing rows
    const nsRows = chatbotList?.filter(
      (row) => row.namespace === props.namespace
    )
    if (nsRows?.find((row) => row.job.jobId === job.jobId)) {
      toast.info(
        'This compute job result is already being used by the chatbot.'
      )
      return
    }
    // Do not clear existing KBs; we will aggregate and upload in one session

    let uploadToastId: Id | undefined
    try {
      setIsUploadingKnowledge(true)
      props.onStatusChange?.('uploading')

      // Show an info toast while uploading knowledge; update it on success/error
      uploadToastId = showUploadingToast('Uploading knowledge…')

      const signerToUse =
        job.owner.toLowerCase() === autoWallet?.address.toLowerCase()
          ? autoWallet
          : signer

      if (!signerToUse)
        throw new Error('Connect the wallet that owns this compute job.')

      let fileContent: string
      let resultFilename: string
      if (job.isOceanNodeJob) {
        const [result] = await getNodeUseCaseResults(
          job,
          signerToUse,
          (path) => {
            const name = path.split('/').pop().toLowerCase()
            return name.startsWith('final_output') && name.endsWith('.json')
          }
        )
        fileContent = result.content
        resultFilename = result.filename
      } else {
        const datasetDDO = await getAsset(job.inputDID[0], newCancelToken())
        const endpoint = datasetDDO?.services[0]?.serviceEndpoint
        if (!endpoint)
          throw new Error('The dataset compute provider is unavailable.')
        // Determine correct result index: prefer a file named "final_output"
        const results = Array.isArray(job.results) ? job.results : []
        let resultIndex = 0
        if (results.length > 0) {
          const byName = results.findIndex(
            (r) =>
              typeof r?.filename === 'string' &&
              r.filename.toLowerCase().includes('final_output')
          )
          if (byName !== -1) {
            resultIndex = byName
          } else {
            // fallback: pick the last item of type 'output' if available
            for (let i = results.length - 1; i >= 0; i--) {
              const r = results[i]
              if (r?.type === 'output') {
                resultIndex = i
                break
              }
            }
          }
        }

        const url = await ProviderInstance.getComputeResultUrl(
          endpoint,
          signerToUse,
          job.jobId,
          resultIndex
        )

        const response = await fetch(url)

        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`)
        }

        fileContent = await response.text()
        resultFilename = results[resultIndex]?.filename || '#' + resultIndex
      }

      // Check if the content looks like a traceback or error message
      if (
        fileContent.trim().startsWith('Traceback') ||
        fileContent.trim().startsWith('Error') ||
        fileContent.trim().startsWith('Exception') ||
        fileContent.includes('Traceback (most recent call last)')
      ) {
        console.error('❌ Compute job returned error/traceback:', fileContent)
        updateToastError(uploadToastId, 'Compute job failed — check status')
        setIsUploadingKnowledge(false)
        return
      }

      let chatBotResults: ChatbotResult[] = []
      try {
        const parsedContent = JSON.parse(fileContent)

        // Use actual Ocean Protocol compute job format directly
        const oceanProtocolData = Array.isArray(parsedContent)
          ? parsedContent
          : [parsedContent]

        // Wrap in our expected structure for frontend consistency
        chatBotResults = [
          {
            knowledgeBase: {
              chunks: oceanProtocolData
            },
            domainInfo: {
              domain:
                job.assetName?.toLowerCase().replace(/[^a-z0-9]/g, '-') ||
                'compute-job-result',
              entities: [],
              description: `Knowledge from compute job: ${
                job.assetName || job.jobId
              } (result: ${resultFilename})`
            }
          }
        ]
      } catch (e) {
        console.error('❌ JSON parsing failed:', e)
        console.error(
          '❌ File content that failed to parse:',
          fileContent.substring(0, 500)
        )
        updateToastError(
          uploadToastId,
          'Failed to parse compute job result — invalid JSON'
        )
        setIsUploadingKnowledge(false)
        return
      }

      const newUseCaseData: ChatbotUseCaseData = {
        job,
        result: chatBotResults,
        namespace: props.namespace
      }

      try {
        // 1. Save to IndexedDB first for persistence
        await createOrUpdateChatbot(newUseCaseData)

        // 2. Delta upload: only send the newly added job to avoid duplicate IDs on backend
        const uploadResponse = await chatbotApi.uploadKnowledge([
          newUseCaseData
        ])

        if (uploadResponse.success) {
          // Immediately refresh backend knowledge status after upload
          props.onStatusChange?.('processing')
          props.onForceRefresh?.()
          const successMsg = `Data ready! ${
            uploadResponse.chunks_processed
          } pieces of information uploaded. Session: ${uploadResponse.session_id.slice(
            -8
          )}`
          updateToastSuccess(uploadToastId, successMsg)
        } else {
          throw new Error(uploadResponse.message || 'Upload failed')
        }
      } catch (error) {
        LoggerInstance.error('❌ Knowledge upload failed:', error as any)
        updateToastError(
          uploadToastId,
          'Could not add compute result to chatbot'
        )
        props.onStatusChange?.('no-knowledge')
      } finally {
        setIsUploadingKnowledge(false)
      }
    } catch (error) {
      LoggerInstance.error('❌ Failed to process compute job:', error as any)
      // Ensure the loading toast transitions and auto-closes
      updateToastError(
        uploadToastId,
        error instanceof Error
          ? error.message
          : 'Could not process compute job result'
      )
      setIsUploadingKnowledge(false)
      props.onStatusChange?.('no-knowledge')
    }
  }

  const deleteJobResultFromDB = async (job: ComputeJobMetaData) => {
    if (
      !confirm(`Are you sure you want to remove this result from the chatbot?`)
    )
      return

    const rowToDelete = chatbotList.find((row) => row.job.jobId === job.jobId)
    if (!rowToDelete) return

    try {
      setIsUploadingKnowledge(true)

      // 1. Remove only this item from IndexedDB
      if (rowToDelete.id !== undefined) {
        await deleteChatbot(rowToDelete.id)
      }

      // 2. Compute remaining KBs in this namespace based on current list
      const remaining = chatbotList
        .filter((row) => row.namespace === props.namespace)
        .filter((row) => row.job.jobId !== job.jobId)

      if (remaining.length > 0) {
        // Backend forbids duplicate IDs: replace session knowledge to reflect remaining items
        await chatbotApi.replaceSessionKnowledge(remaining)
        props.onForceRefresh?.()
        updateToastSuccess(null, 'Data updated')
      } else {
        // If no KBs remain, reset the session per strategy B
        await chatbotApi.resetSession()
        props.onForceRefresh?.()
        updateToastSuccess(null, 'Data removed and session reset')
        props.onStatusChange?.('no-knowledge')
      }
    } catch (error) {
      LoggerInstance.error('Knowledge update failed:', error as any)
      updateToastError(null, 'Failed to update knowledge base')
    } finally {
      setIsUploadingKnowledge(false)
    }
  }

  const clearData = async () => {
    if (!confirm('All chatbot data will be removed from your cache. Proceed?'))
      return

    try {
      setIsUploadingKnowledge(true)

      // Clear from IndexedDB (namespace only)
      await clearChatbotByNamespace(props.namespace)

      // Also delete server-side session and rotate a new one
      await chatbotApi.resetSession()

      // Immediately refresh backend knowledge status
      props.onForceRefresh?.()

      updateToastSuccess(
        null,
        'Chatbot data was cleared and session reset. Add compute job results to start over.'
      )
      props.onStatusChange?.('no-knowledge')
    } catch (error) {
      LoggerInstance.error('❌ Failed to clear data:', error as any)
      updateToastError(null, 'Failed to clear chatbot data')
    } finally {
      setIsUploadingKnowledge(false)
    }
  }

  const getCustomActionsPerComputeJob: GetCustomActions = (
    job: ComputeJobMetaData
  ) => {
    const addAction = {
      label: <span>Add</span>,
      onClick: (j: ComputeJobMetaData) => {
        addComputeResultToUseCaseDB(j)
      }
    }
    const deleteAction = {
      label: <span>Remove</span>,
      onClick: (j: ComputeJobMetaData) => {
        deleteJobResultFromDB(j)
      }
    }

    const viewContainsResult = chatbotList?.find(
      (row) => row.job.jobId === job.jobId && row.namespace === props.namespace
    )

    const actionArray = [] as ReturnType<GetCustomActions>

    if (viewContainsResult) {
      actionArray.push(deleteAction)
    } else actionArray.push(addAction)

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
            This chatbot project is waiting for compute assets on OP Sepolia.
          </p>
        )}

        <div className={styles.actions}>
          <Button onClick={() => clearData()} disabled={isUploadingKnowledge}>
            Clear Data
          </Button>
        </div>
      </Accordion>
    </div>
  )
}
