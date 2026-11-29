import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAccount } from 'wagmi'
import { useAutomation } from '@context/Automation/AutomationProvider'
import { useUserPreferences } from '@context/UserPreferences'
import { getComputeJobs } from '@utils/compute'
import { matchesUseCaseJob } from '@utils/useCaseCompute'
import axios from 'axios'

export function useUseCaseComputeJobs(
  algorithms: Record<number, string | string[]>,
  datasets?: Record<number, string[]>
) {
  const { chainIds } = useUserPreferences()
  const { address: accountId } = useAccount()
  const { autoWallet } = useAutomation()
  const autoAddress = autoWallet?.address
  const [jobs, setJobs] = useState<ComputeJobMetaData[]>([])
  const [isLoadingJobs, setIsLoadingJobs] = useState(false)
  const [historyError, setHistoryError] = useState(false)
  const [refreshCount, setRefreshCount] = useState(0)
  const refetchJobs = useCallback(
    () => setRefreshCount((count) => count + 1),
    []
  )
  const configuredChains = useMemo(
    () =>
      chainIds.filter(
        (id) => algorithms[id]?.length && (!datasets || datasets[id]?.length)
      ),
    [algorithms, chainIds, datasets]
  )

  useEffect(() => {
    setJobs([])
    setHistoryError(false)
    if (!accountId || !configuredChains.length) {
      setIsLoadingJobs(false)
      return
    }

    const source = axios.CancelToken.source()
    const owners = [
      ...new Set(
        [accountId, autoAddress]
          .filter(Boolean)
          .map((address) => address.toLowerCase())
      )
    ]

    setIsLoadingJobs(true)
    Promise.all(
      owners.map((address) =>
        getComputeJobs(configuredChains, address, null, source.token)
      )
    )
      .then((results) => {
        if (source.token.reason) return
        const matches = results.flatMap(({ computeJobs }) =>
          computeJobs.filter((job) =>
            matchesUseCaseJob(job, algorithms, datasets)
          )
        )
        setJobs(
          [...new Map(matches.map((job) => [job.jobId, job])).values()].sort(
            (a, b) => Number(b.dateCreated) - Number(a.dateCreated)
          )
        )
        setHistoryError(results.some(({ error }) => !!error))
      })
      .catch(() => {
        if (!source.token.reason) setHistoryError(true)
      })
      .finally(() => {
        if (!source.token.reason) setIsLoadingJobs(false)
      })

    return () => source.cancel()
  }, [
    accountId,
    autoAddress,
    algorithms,
    datasets,
    configuredChains,
    refreshCount
  ])

  return {
    jobs,
    isConfigured: configuredChains.length > 0,
    isLoadingJobs,
    historyError,
    refetchJobs
  }
}
