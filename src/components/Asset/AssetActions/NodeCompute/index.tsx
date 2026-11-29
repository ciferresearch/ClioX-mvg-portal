import { ReactElement, useEffect, useRef, useState } from 'react'
import { Signer } from 'ethers'
import { useNetwork } from 'wagmi'
import Button from '@shared/atoms/Button'
import {
  AGROSPAI_NODE,
  OP_SEPOLIA,
  NodeEnvironment,
  NodeComputeResource,
  NodeJob,
  getNodeEnvironments,
  getNodeRequestedResources,
  isPaidNodeRoom,
  prepareNodeCompute,
  startNodeCompute,
  getNodeJob,
  getNodeJobs,
  getNodeResult,
  stopNodeCompute,
  isNodeJobTerminal,
  isNodeJobSuccessful
} from '@utils/nodeCompute'
import {
  NodePaidComputeQuote,
  orderNodePaidAsset,
  prepareNodePaidCompute,
  startNodePaidCompute
} from '@utils/nodePaidCompute'
import styles from './index.module.css'

function isGpuResource({ id, type }: NodeComputeResource): boolean {
  return type?.toLowerCase() === 'gpu' || /^gpu/i.test(id)
}

const resourceLabels = {
  cpu: { name: 'CPU', unit: 'vCPU' },
  ram: { name: 'Memory', unit: 'GiB' },
  disk: { name: 'Disk', unit: 'GiB' }
}

export default function NodeCompute({
  asset,
  signer,
  accountId,
  walletSigner,
  walletAccountId
}: {
  asset: AssetExtended
  signer: Signer
  accountId: string
  walletSigner?: Signer
  walletAccountId?: string
}): ReactElement {
  const { chain } = useNetwork()
  const [dataset, setDataset] = useState('')
  const [algorithm, setAlgorithm] = useState('')
  const [environments, setEnvironments] = useState<NodeEnvironment[]>([])
  const [environmentId, setEnvironmentId] = useState('')
  const [duration, setDuration] = useState(300)
  const [job, setJob] = useState<NodeJob>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [checked, setChecked] = useState(false)
  const isPriced = asset.stats?.price?.value > 0
  const [mode, setMode] = useState<'free' | 'paid'>(() =>
    isPriced ? 'paid' : 'free'
  )
  const [quote, setQuote] = useState<NodePaidComputeQuote>()
  const [assetOrderTx, setAssetOrderTx] = useState('')
  const submitting = useRef(false)
  const activeSigner = mode === 'paid' ? walletSigner : signer
  const activeAccount = mode === 'paid' ? walletAccountId : accountId
  const storageKey = `cliox-op-compute:${activeAccount?.toLowerCase()}`
  const running = job && !isNodeJobTerminal(job)
  const jobId = job?.jobId
  const terminal = job ? isNodeJobTerminal(job) : false
  const room = environments.find((env) => env.id === environmentId)
  const eligibleRooms = environments.filter((env) =>
    mode === 'paid' ? isPaidNodeRoom(env) : !!env.free
  )
  const limits = mode === 'paid' ? room : room?.free
  const resourceLimits = limits?.resources || []
  const requestedResources =
    quote?.plan?.resources ||
    (room ? getNodeRequestedResources(room, mode) : [])

  useEffect(() => {
    setDataset(asset.metadata.type === 'dataset' ? asset.id : '')
    setAlgorithm(asset.metadata.type === 'algorithm' ? asset.id : '')
    setChecked(false)
  }, [asset.id, asset.metadata.type])

  useEffect(() => {
    let active = true
    getNodeEnvironments()
      .then((envs) => {
        if (!active) return
        setEnvironments(envs)
        if (!envs.some((env) => env.free?.maxJobs > 0)) {
          if (envs.some(isPaidNodeRoom)) setMode('paid')
        } else if (!envs.some(isPaidNodeRoom)) {
          setMode('free')
        }
        if (!envs.length) setError('AgrospAI has no available compute room.')
      })
      .catch((e) => active && setError(e.message))
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const first = environments.find((env) =>
      mode === 'paid' ? isPaidNodeRoom(env) : !!env.free
    )
    setEnvironmentId(first?.id || '')
    const limits = mode === 'paid' ? first : first?.free
    if (limits)
      setDuration(
        Math.max(limits.minJobDuration, Math.min(300, limits.maxJobDuration))
      )
  }, [environments, mode])

  useEffect(() => {
    setJob(undefined)
    setMessage('')
    if (!activeAccount) return
    let active = true
    try {
      const jobId = localStorage.getItem(storageKey)
      if (jobId)
        getNodeJob(jobId)
          .then((result) => {
            if (active) setJob(result)
          })
          .catch((e) => active && setError(e.message))
    } catch {
      /* Storage can be unavailable in private browsing. */
    }
    return () => {
      active = false
    }
  }, [activeAccount, storageKey])

  useEffect(() => {
    if (!jobId || terminal) return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const current = await getNodeJob(jobId)
        if (active) {
          setJob(current)
          if (isNodeJobTerminal(current)) return
        }
      } catch (e) {
        if (active)
          setError(
            `Status check failed: ${e.message}. The job may still be running; do not submit a duplicate.`
          )
      }
      if (active) timer = setTimeout(poll, 5000)
    }
    timer = setTimeout(poll, 1500)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [jobId, terminal])

  async function recover() {
    setBusy(true)
    setError('')
    try {
      const jobs = await getNodeJobs(activeAccount)
      if (!jobs.length)
        throw new Error('No AgrospAI compute jobs found for this wallet.')
      setJob(jobs[0])
      try {
        localStorage.setItem(storageKey, jobs[0].jobId)
      } catch {
        /* Optional recovery. */
      }
      setMessage('Loaded the latest compute job for this wallet.')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function stop() {
    setBusy(true)
    setError('')
    try {
      await stopNodeCompute(jobId, activeSigner)
      setJob(await getNodeJob(jobId))
      setMessage('Stop requested. Waiting for AgrospAI to confirm termination.')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    setChecked(false)
    setQuote(undefined)
    setAssetOrderTx('')
  }, [
    dataset,
    algorithm,
    environmentId,
    duration,
    mode,
    activeAccount,
    chain?.id
  ])

  async function submit(start: boolean) {
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    setError('')
    setMessage(
      mode === 'paid'
        ? 'Checking assets and requesting a quote…'
        : 'Checking indexed assets, free pricing and encrypted files…'
    )
    try {
      let submitted: NodeJob
      if (mode === 'paid') {
        if (!activeSigner || chain?.id !== OP_SEPOLIA)
          throw new Error('Connect your wallet on OP Sepolia.')
        if (!start) {
          const review = await prepareNodePaidCompute(
            dataset.trim(),
            algorithm.trim(),
            environmentId,
            duration,
            activeSigner
          )
          setQuote(review)
          setMessage('Review the quote before paying and starting compute.')
          return
        }
        if (!quote) return
        submitted = await startNodePaidCompute(quote, activeSigner, setMessage)
      } else {
        const plan = await prepareNodeCompute(
          dataset.trim(),
          algorithm.trim(),
          environmentId,
          duration
        )
        setChecked(true)
        if (!start) {
          setMessage(
            'File and pricing checks passed. AgrospAI will enforce credentials and algorithm permissions when starting the job.'
          )
          return
        }
        if (!activeSigner || chain?.id !== OP_SEPOLIA)
          throw new Error('Connect your wallet on OP Sepolia.')
        setMessage(
          'Confirm the compute request signature in your wallet. No payment transaction is required for this free room.'
        )
        submitted = await startNodeCompute(plan, activeSigner)
      }
      setQuote(undefined)
      setJob(submitted)
      try {
        localStorage.setItem(storageKey, submitted.jobId)
      } catch {
        /* Optional recovery. */
      }
      setMessage('Compute request accepted by AgrospAI.')
    } catch (e) {
      setChecked(false)
      setQuote(undefined)
      setMessage('')
      setError(e.message)
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  async function buyAsset(did: string) {
    if (!quote || !activeSigner || submitting.current) return
    submitting.current = true
    setBusy(true)
    setError('')
    setMessage('Checking the asset price…')
    try {
      const hash = await orderNodePaidAsset(
        quote,
        did,
        activeSigner,
        setMessage
      )
      setAssetOrderTx(hash)
      setMessage(
        'Asset order confirmed. Review the price again when you are ready to start compute.'
      )
    } catch (error) {
      setMessage('')
      setError(error.message)
    } finally {
      setQuote(undefined)
      setBusy(false)
      submitting.current = false
    }
  }

  async function download(index: number, filename: string) {
    setBusy(true)
    setError('')
    try {
      const blob = await getNodeResult(job.jobId, index, activeSigner)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={styles.compute} aria-label="AgrospAI compute">
      <h3>Compute with AgrospAI</h3>
      <fieldset disabled={busy || !!running}>
        <label htmlFor="node-compute-mode">Compute type</label>
        <select
          id="node-compute-mode"
          value={mode}
          onChange={(e) => {
            setMode(e.target.value === 'paid' ? 'paid' : 'free')
            setError('')
            setMessage('')
          }}
        >
          <option value="free" disabled={!environments.some((env) => env.free)}>
            Free compute
          </option>
          <option value="paid" disabled={!environments.some(isPaidNodeRoom)}>
            Paid compute
          </option>
        </select>
        <label htmlFor="node-dataset">Dataset DID</label>
        <input
          id="node-dataset"
          value={dataset}
          onChange={(e) => setDataset(e.target.value)}
          placeholder="did:op:…"
        />
        <label htmlFor="node-algorithm">Algorithm DID</label>
        <input
          id="node-algorithm"
          value={algorithm}
          onChange={(e) => setAlgorithm(e.target.value)}
          placeholder="did:op:…"
        />
        <label htmlFor="node-room">Compute room</label>
        <select
          id="node-room"
          value={environmentId}
          onChange={(e) => {
            const selected = eligibleRooms.find(
              (env) => env.id === e.target.value
            )
            const bounds = mode === 'paid' ? selected : selected?.free
            if (bounds)
              setDuration(
                Math.max(
                  bounds.minJobDuration,
                  Math.min(duration, bounds.maxJobDuration)
                )
              )
            setEnvironmentId(e.target.value)
          }}
        >
          {eligibleRooms.map((env) => (
            <option key={env.id} value={env.id}>
              {env.description} · {mode === 'paid' ? 'Paid' : 'Free'}
            </option>
          ))}
        </select>
        <label htmlFor="node-duration">Maximum runtime (seconds)</label>
        <input
          id="node-duration"
          type="number"
          min={limits?.minJobDuration}
          max={limits?.maxJobDuration}
          value={duration}
          onChange={(e) => setDuration(Number(e.target.value))}
        />
        {limits && (
          <p className={styles.runtimeHelp}>
            Allowed runtime {limits.minJobDuration}–{limits.maxJobDuration}{' '}
            seconds
          </p>
        )}
        {room && (
          <p>
            <a href={AGROSPAI_NODE} target="_blank" rel="noreferrer">
              AgrospAI Ocean Node
            </a>
          </p>
        )}
      </fieldset>
      {resourceLimits.length > 0 && (
        <section className={styles.resources} aria-label="Room configuration">
          <h4>Room configuration</h4>
          <dl>
            {resourceLimits.map((resource) => {
              const { id, min, max } = resource
              const { name, unit } = resourceLabels[id] || {
                name: isGpuResource(resource) ? `GPU (${id})` : id,
                unit: ''
              }
              const amount =
                requestedResources.find((item) => item.id === id)?.amount ?? 0
              return (
                <div key={id}>
                  <dt>{name}</dt>
                  <dd>
                    <strong>
                      Requested {amount} {unit}
                    </strong>
                    <span>
                      Room limit {min === max ? min : `${min}–${max}`} {unit}
                    </span>
                  </dd>
                </div>
              )
            })}
          </dl>
          {!resourceLimits.some(
            (resource) => isGpuResource(resource) && resource.max > 0
          ) && <p>GPU resources are unavailable in this room.</p>}
        </section>
      )}
      {quote && (
        <div>
          <h4>Paid compute quote</h4>
          <ul>
            {quote.charges.map(({ label, amount, symbol }, index) => (
              <li key={index}>
                {label} · {amount} {symbol}
              </li>
            ))}
          </ul>
          <p>
            The deposit funds the maximum compute fee. Network gas is separate.
          </p>
          {quote.orders?.some(({ purchase }) => purchase?.type === 'fixed') && (
            <>
              <p>
                Order an asset separately and use the order when you start
                compute.
              </p>
              <div className={styles.buttons}>
                {quote.orders
                  .filter(({ purchase }) => purchase?.type === 'fixed')
                  .map(({ name, input }) => (
                    <Button
                      key={input.documentId}
                      type="button"
                      disabled={
                        busy ||
                        !!running ||
                        !activeSigner ||
                        chain?.id !== OP_SEPOLIA
                      }
                      onClick={() => buyAsset(input.documentId)}
                    >
                      Buy access to {name}
                    </Button>
                  ))}
              </div>
            </>
          )}
        </div>
      )}
      <div className={styles.buttons}>
        <Button disabled={busy || !activeAccount} onClick={recover}>
          Load latest job
        </Button>
        <Button
          disabled={
            busy ||
            !!running ||
            !dataset ||
            !algorithm ||
            !room ||
            (mode === 'paid' && (!activeSigner || chain?.id !== OP_SEPOLIA))
          }
          onClick={() => submit(false)}
        >
          {mode === 'paid' ? 'Review price' : 'Check assets'}
        </Button>
        <Button
          style="primary"
          disabled={
            busy ||
            !!running ||
            (mode === 'paid' ? !quote : !checked) ||
            !activeSigner ||
            chain?.id !== OP_SEPOLIA
          }
          onClick={() => submit(true)}
        >
          {mode === 'paid' ? 'Pay and start compute' : 'Start free compute'}
        </Button>
      </div>
      {!activeSigner && (
        <p>Connect your wallet to start compute and download results.</p>
      )}
      {activeSigner && chain?.id !== OP_SEPOLIA && (
        <p>Switch your wallet to OP Sepolia to start compute.</p>
      )}
      {message && <p role="status">{message}</p>}
      {assetOrderTx && (
        <p>
          <a
            href={`https://sepolia-optimism.etherscan.io/tx/${assetOrderTx}`}
            target="_blank"
            rel="noreferrer"
          >
            View asset order transaction
          </a>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {job && (
        <div>
          <p>
            Job: <code className={styles.jobId}>{job.jobId}</code>
          </p>
          <p role="status">
            {job.statusText} ({job.status})
          </p>
          {running && (
            <Button disabled={busy || !activeSigner} onClick={stop}>
              Stop job
            </Button>
          )}
          {isNodeJobTerminal(job) && (
            <p>
              {isNodeJobSuccessful(job)
                ? 'Container completed successfully. Download the output to verify its contents.'
                : `Job did not complete successfully. Exit code: ${
                    job.terminationDetails?.exitCode ?? 'unavailable'
                  }. Check the logs below.`}
            </p>
          )}
          <div className={styles.buttons}>
            {job.results?.map((result) => (
              <Button
                key={result.index}
                disabled={busy || !activeSigner}
                onClick={() =>
                  download(
                    result.index,
                    result.filename || `${result.type}-${result.index}`
                  )
                }
              >
                Download {result.type}
              </Button>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
