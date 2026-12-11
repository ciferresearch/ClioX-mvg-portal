import { useEffect, useState } from 'react'
import { toast } from 'react-toastify'
import { getNodeComputeHistory } from '@utils/nodeComputeHistory'
import { isNodeJobTerminal } from '@utils/nodeCompute'
import ComputeHistory from '../Compute/History'
import ComputeJobs from '../../../Profile/History/ComputeJobs'

export default function NodeHistory({
  account,
  assetId,
  revision
}: {
  account: string
  assetId: string
  revision: number
}) {
  const [jobs, setJobs] = useState<ComputeJobMetaData[]>([])
  const [loading, setLoading] = useState(true)
  const [refresh, setRefresh] = useState(0)
  const refetch = () => setRefresh((n) => n + 1)
  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout>
    async function fetchJobs(polling = false) {
      try {
        const rows = await getNodeComputeHistory(account, assetId)
        if (!active) return
        setJobs(rows)
        polling = rows.some((job) => !isNodeJobTerminal(job))
      } catch (error) {
        if (active) toast.error(error.message)
      } finally {
        if (active) {
          setLoading(false)
          if (polling) timer = setTimeout(() => fetchJobs(true), 5000)
        }
      }
    }
    setLoading(true)
    fetchJobs()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [account, assetId, revision, refresh])
  return (
    <ComputeHistory title="Your Compute Jobs" refetchJobs={refetch}>
      <ComputeJobs
        minimal
        jobs={jobs}
        isLoading={loading}
        refetchJobs={refetch}
      />
    </ComputeHistory>
  )
}
