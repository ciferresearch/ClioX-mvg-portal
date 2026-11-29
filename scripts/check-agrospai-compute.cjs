// Read-only discovery by default. --run-free submits one bounded smoke job.
// No user wallet, private data, paid transaction, or production configuration.
const { Wallet, utils } = require('ethers')

const endpoint = 'https://ocean-node.agrospai.udl.cat'
const chainId = '11155420'
const wallet = Wallet.createRandom()
let peerId
let bindPeer = true

async function request(path, options) {
  const response = await fetch(`${endpoint}${path}`, {
    ...options,
    signal: AbortSignal.timeout(30000)
  })
  const body = await response.text()
  if (!response.ok)
    throw new Error(`HTTP ${response.status}: ${body.slice(0, 1500)}`)
  try {
    return JSON.parse(body)
  } catch {
    return body
  }
}

async function auth(command) {
  const nonce = Date.now().toString()
  const hash = utils.keccak256(
    utils.toUtf8Bytes(
      `${wallet.address}${nonce}${command}${bindPeer ? peerId : ''}`
    )
  )
  return {
    consumerAddress: wallet.address,
    nonce,
    signature: await wallet.signMessage(utils.arrayify(hash))
  }
}

async function main() {
  const status = await request('/')
  peerId = status.nodeId
  if (!status.chainIds?.includes(chainId))
    throw new Error('OP Sepolia not advertised')
  const environments = await request(
    `/api/services/computeEnvironments?chainId=${chainId}`
  )
  const environment = environments.find(
    (env) => env.free?.maxJobs > 0 && !env.free?.access?.addresses?.length
  )
  console.log(
    JSON.stringify(
      { endpoint, chainIds: status.chainIds, environment },
      null,
      2
    )
  )
  if (!process.argv.includes('--run-free')) return
  if (!environment) throw new Error('No public free environment available')

  const payload = {
    environment: environment.id,
    maxJobDuration: 30,
    queueMaxWaitTime: 0,
    datasets: [],
    resources: [
      { id: 'cpu', amount: 1 },
      { id: 'ram', amount: 1 },
      { id: 'disk', amount: 1 }
    ],
    algorithm: {
      meta: {
        language: 'py',
        version: '1.0',
        container: {
          image: 'python',
          tag: '3.11-slim',
          entrypoint: 'python $ALGO'
        },
        rawcode:
          "import json, pathlib\np=pathlib.Path('/data/outputs')\np.mkdir(parents=True,exist_ok=True)\n(p/'cliox-smoke.json').write_text(json.dumps({'test':'cliox-agrospai','result':2+2}))\nprint('CLIOX_AGROSPAI_SMOKE_OK: 4')\n"
      }
    },
    metadata: { purpose: 'Clio-X interoperability smoke test' }
  }
  async function submit() {
    return request('/api/services/freeCompute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, ...(await auth('freeStartCompute')) })
    })
  }
  let job
  try {
    job = await submit()
  } catch (error) {
    if (!error.message.includes('nonce signature mismatch')) throw error
    console.log('Using deployed Node signature format without peer ID')
    bindPeer = false
    job = await submit()
  }
  console.log('SUBMITTED', JSON.stringify(job))
  const jobId = (Array.isArray(job) ? job[0] : job)?.jobId
  if (!jobId) throw new Error('No job ID returned')
  for (let attempt = 0; attempt < 36; attempt++) {
    const query = new URLSearchParams({
      ...(await auth('getComputeStatus')),
      jobId
    })
    const jobs = await request(`/api/services/compute?${query}`)
    console.log('STATUS', JSON.stringify(jobs))
    const current = Array.isArray(jobs) ? jobs[0] : jobs
    if ([70, 71].includes(current?.status)) {
      if (current.terminationDetails?.exitCode !== 0)
        throw new Error('Compute finished without a successful container exit')
      if (!current.results?.some((result) => result.type === 'output'))
        throw new Error('Compute finished without a published output artifact')
      console.log(
        'PASS: container exited successfully and output artifact was published'
      )
      return
    }
    if (
      [2, 11, 13, 14, 21, 22, 31, 32, 33, 41, 42, 61, 62].includes(
        current?.status
      )
    )
      throw new Error(`Compute failed: ${current.statusText}`)
    await new Promise((resolve) => setTimeout(resolve, 5000))
  }
  throw new Error(
    `Polling deadline reached for ${jobId}; job was limited to 30s runtime`
  )
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
