import {
  BigNumber,
  Contract,
  Signer,
  constants,
  providers,
  utils
} from 'ethers'
import type { ProviderFees } from '@oceanprotocol/lib'
import erc20 from '@oceanprotocol/contracts/artifacts/contracts/templates/ERC20TemplateEnterprise.sol/ERC20TemplateEnterprise.json'
import exchange from '@oceanprotocol/contracts/artifacts/contracts/pools/fixedRate/FixedRateExchange.sol/FixedRateExchange.json'
import dispenser from '@oceanprotocol/contracts/artifacts/contracts/pools/dispenser/Dispenser.sol/Dispenser.json'
import {
  consumeMarketFixedSwapFee,
  consumeMarketOrderFee,
  marketFeeAddress
} from '../../app.config'
import { getOceanConfig } from './ocean'
import {
  computeService,
  getNodeAssetPrices,
  getNodeComputeAsset,
  getNodeEnvironments,
  getNodeJobs,
  isPaidNodeRoom,
  isNodeJobTerminal,
  NodeComputeAsset,
  NodeComputeInput,
  NodeComputePlan,
  NodeHttpError,
  NodeJob,
  OP_SEPOLIA,
  postNodeCompute,
  signedCommand,
  validateNodeComputeFiles
} from './nodeCompute'

// The production AgrospAI OP Sepolia deployment uses the enterprise Escrow v2.
const escrowAddress = '0x8bA04715B1b210f710426b21A29887EEd4EA6751'
const escrowAbi = [
  'function getUserFunds(address payer, address token) view returns (tuple(uint256 available, uint256 locked))',
  'function getAuthorizations(address token, address payer, address payee) view returns (tuple(address payee,uint256 maxLockedAmount,uint256 currentLockedAmount,uint256 maxLockSeconds,uint256 maxLockCounts,uint256 currentLocks,uint256 expiryTimestamp)[])',
  'function deposit(address token, uint256 amount)',
  'function authorize(address token,address payee,uint256 maxLockedAmount,uint256 maxLockSeconds,uint256 maxLockCounts,uint256 expiryTimestamp)'
]
const tokenAbi = [
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address owner,address spender) view returns (uint256)',
  'function approve(address spender,uint256 amount) returns (bool)'
]
const zero = constants.AddressZero
const oneDatatoken = utils.parseEther('1')
const isTxHash = (value: unknown): value is string =>
  typeof value === 'string' && utils.isHexString(value, 32)
const sameAddress = (left?: string, right?: string) =>
  !!left && !!right && left.toLowerCase() === right.toLowerCase()

interface Payment {
  chainId: number
  token: string
  escrowAddress: string
  payee: string
  minLockSeconds: number
  amount: string
}

interface NodeAssetQuote {
  did: string
  serviceId: string
  chainId: number
  consumerAddress: string
  datatoken: string
  validOrder?: string | false
  providerFee?: ProviderFees
}

interface Amount {
  token: string
  amount: BigNumber
}

interface OrderQuote {
  input: NodeComputeInput
  name: string
  datatoken: string
  serviceIndex: number
  validOrder?: string
  providerFee?: ProviderFees
  providerCost?: Amount
  publisherCost?: Amount
  consumeCost?: Amount
  purchase?:
    | { type: 'fixed'; exchangeId: string; price: Amount }
    | { type: 'free' }
}

interface Checkout {
  id: string
  orders: Record<string, string>
  escrowTx?: string
  launch?: string
}

export interface NodePaidComputeQuote {
  account: string
  plan: NodeComputePlan
  payment: Payment
  assets: [NodeComputeAsset, NodeComputeAsset]
  orders: [OrderQuote, OrderQuote]
  charges: { label: string; amount: string; symbol: string }[]
  deposit: Amount
  checkoutKey: string
}

function readCheckout(key: string): Checkout | undefined {
  try {
    const record = JSON.parse(localStorage.getItem(key))
    if (record?.id && record?.orders) return record
  } catch {
    // Read failures surface if the checkout cannot be saved before ordering.
  }
}

function saveCheckout(key: string, checkout: Checkout) {
  try {
    localStorage.setItem(key, JSON.stringify(checkout))
  } catch {
    throw new Error(
      'Enable browser storage to save paid orders before starting compute.'
    )
  }
}

async function walletAccount(signer: Signer): Promise<string> {
  if (!signer?.provider || (await signer.getChainId()) !== OP_SEPOLIA)
    throw new Error('Connect your wallet on OP Sepolia to review paid compute.')
  return signer.getAddress()
}

async function readOrders(
  checkout: Checkout | undefined,
  signer: Signer
): Promise<Record<string, string>> {
  if (
    isTxHash(checkout?.escrowTx) &&
    !(await signer.provider.getTransactionReceipt(checkout.escrowTx))
  )
    throw new Error(
      `An escrow transaction is still pending (${checkout.escrowTx}). Check your wallet before retrying.`
    )
  const orders = {}
  for (const [did, hash] of Object.entries(checkout?.orders || {})) {
    if (!isTxHash(hash)) continue
    const receipt = await signer.provider.getTransactionReceipt(hash)
    if (!receipt)
      throw new Error(
        `An asset order is still pending (${hash}). Check your wallet before retrying.`
      )
    if (receipt.status === 1) orders[did] = receipt.transactionHash
  }
  return orders
}

function swapFee() {
  return utils.parseEther(consumeMarketFixedSwapFee).div(100)
}

async function quoteOrder(
  asset: NodeComputeAsset,
  input: NodeComputeInput,
  quote: NodeAssetQuote,
  payee: string,
  signer: Signer,
  account: string
): Promise<OrderQuote> {
  const service = computeService(asset)
  if (
    quote?.did !== asset.id ||
    quote.serviceId !== service.id ||
    Number(quote.chainId) !== OP_SEPOLIA ||
    !sameAddress(quote.datatoken, service.datatokenAddress) ||
    !sameAddress(quote.consumerAddress, payee)
  )
    throw new Error(
      `AgrospAI returned an invalid order quote for ${asset.metadata.name}.`
    )

  const validOrder = quote.validOrder || undefined
  const { providerFee } = quote
  if (
    validOrder &&
    validOrder.toLowerCase() !== input.transferTxId?.toLowerCase()
  )
    throw new Error('AgrospAI returned an unexpected existing order.')
  if (!validOrder && !providerFee)
    throw new Error(
      `AgrospAI did not return the signed fee for ${asset.metadata.name}.`
    )
  const config = getOceanConfig(OP_SEPOLIA)
  if (
    providerFee &&
    !sameAddress(providerFee.providerFeeAddress, config.providerAddress)
  )
    throw new Error('AgrospAI returned an unexpected provider fee recipient.')
  const order: OrderQuote = {
    input,
    name: asset.metadata.name,
    datatoken: service.datatokenAddress,
    serviceIndex: asset.services.indexOf(service),
    validOrder,
    providerFee,
    providerCost: providerFee && {
      token: providerFee.providerFeeToken,
      amount: BigNumber.from(providerFee.providerFeeAmount)
    }
  }
  if (validOrder) return order

  const contract = new Contract(service.datatokenAddress, erc20.abi, signer)
  const [template, balance, publisherFee] = await Promise.all([
    contract.getId(),
    contract.balanceOf(account),
    contract.getPublishingMarketFee()
  ])
  if (Number(template) !== 2)
    throw new Error(
      `${order.name} does not use the supported OP Sepolia datatoken template.`
    )
  order.publisherCost = { token: publisherFee[1], amount: publisherFee[2] }
  order.consumeCost = {
    token: config.oceanTokenAddress,
    amount: utils.parseUnits(consumeMarketOrderFee, 18)
  }
  if (balance.gte(oneDatatoken)) return order

  const prices = getNodeAssetPrices(asset)
  const free = prices.find(
    (price) =>
      price.type === 'dispenser' &&
      sameAddress(price.contract, config.dispenserAddress)
  )
  if (free) {
    const faucet = new Contract(config.dispenserAddress, dispenser.abi, signer)
    const status = await faucet.status(order.datatoken)
    if (
      status.active &&
      status.maxTokens.gte(oneDatatoken) &&
      (status.isMinter || status.balance.gte(oneDatatoken)) &&
      (sameAddress(status.allowedSwapper, zero) ||
        sameAddress(status.allowedSwapper, order.datatoken))
    ) {
      return { ...order, purchase: { type: 'free' } }
    }
  }

  const fixed = prices.find(
    (price) =>
      price.type === 'fixedrate' &&
      sameAddress(price.contract, config.fixedRateExchangeAddress) &&
      isTxHash(price.exchangeId)
  )
  if (!fixed)
    throw new Error(
      `No supported datatoken purchase is available for ${order.name}.`
    )
  const fre = new Contract(
    config.fixedRateExchangeAddress,
    exchange.abi,
    signer
  )
  const listing = await fre.getExchange(fixed.exchangeId)
  if (
    !listing.active ||
    !sameAddress(listing.datatoken, order.datatoken) ||
    !listing.dtSupply.gte(oneDatatoken)
  )
    throw new Error(
      `The fixed-price exchange for ${order.name} is unavailable.`
    )
  const price = await fre.calcBaseInGivenOutDT(
    fixed.exchangeId,
    oneDatatoken,
    swapFee()
  )
  return {
    ...order,
    purchase: {
      type: 'fixed',
      exchangeId: fixed.exchangeId,
      price: { token: listing.baseToken, amount: price.baseTokenAmount }
    }
  }
}

function orderCosts(order: OrderQuote): Amount[] {
  return [
    order.purchase?.type === 'fixed' ? order.purchase.price : undefined,
    order.providerCost,
    order.publisherCost,
    order.consumeCost
  ].filter((cost) => cost && cost.amount.gt(0))
}

function totals(amounts: Amount[]): Map<string, BigNumber> {
  const result = new Map<string, BigNumber>()
  for (const { token, amount } of amounts) {
    if (amount.isZero()) continue
    const key = utils.getAddress(token)
    result.set(key, (result.get(key) || constants.Zero).add(amount))
  }
  return result
}

async function requestQuote(
  assets: [NodeComputeAsset, NodeComputeAsset],
  plan: NodeComputePlan,
  token: string,
  account: string,
  signer: Signer,
  checkoutKey: string,
  transferTxIds: Record<string, string>
): Promise<NodePaidComputeQuote> {
  const withOrder = (input: NodeComputeInput) => ({
    ...input,
    transferTxId: transferTxIds[input.documentId]
  })
  const dataset = withOrder(plan.datasets[0])
  const algorithm = withOrder(plan.algorithm)
  const result = await postNodeCompute<{
    payment: Payment
    datasets: NodeAssetQuote[]
    algorithm: NodeAssetQuote
  }>('initializeCompute', {
    ...plan,
    datasets: [dataset],
    algorithm,
    consumerAddress: account,
    payment: { chainId: OP_SEPOLIA, token, resources: plan.resources }
  })
  const { payment } = result
  const config = getOceanConfig(OP_SEPOLIA)
  if (
    Number(payment?.chainId) !== OP_SEPOLIA ||
    !sameAddress(payment.token, token) ||
    !sameAddress(payment.payee, config.providerAddress) ||
    !sameAddress(payment.escrowAddress, escrowAddress) ||
    !Number.isSafeInteger(payment.minLockSeconds) ||
    payment.minLockSeconds < plan.maxJobDuration ||
    !/^\d+$/.test(payment.amount)
  )
    throw new Error('AgrospAI returned an unexpected OP Sepolia escrow quote.')

  const orders = await Promise.all([
    quoteOrder(
      assets[0],
      dataset,
      result.datasets?.[0],
      payment.payee,
      signer,
      account
    ),
    quoteOrder(
      assets[1],
      algorithm,
      result.algorithm,
      payment.payee,
      signer,
      account
    )
  ])
  const escrow = new Contract(escrowAddress, escrowAbi, signer)
  const { available } = await escrow.getUserFunds(account, token)
  const amount = BigNumber.from(payment.amount)
  const deposit = {
    token,
    amount: amount.gt(available) ? amount.sub(available) : constants.Zero
  }
  const display = async (label: string, cost: Amount) => {
    const contract = new Contract(cost.token, tokenAbi, signer)
    const [symbol, decimals] = await Promise.all([
      contract.symbol(),
      contract.decimals()
    ])
    return { label, symbol, amount: utils.formatUnits(cost.amount, decimals) }
  }
  const charges = await Promise.all([
    ...orders.flatMap((order) =>
      [...totals(orderCosts(order))].map(([token, amount]) =>
        display(order.name, { token, amount })
      )
    ),
    display('Maximum compute fee', { token, amount }),
    display('New escrow deposit', deposit)
  ])
  return {
    account,
    plan,
    payment,
    assets,
    orders,
    charges,
    deposit,
    checkoutKey
  }
}

export async function prepareNodePaidCompute(
  datasetDid: string,
  algorithmDid: string,
  environmentId: string,
  duration: number,
  signer: Signer
): Promise<NodePaidComputeQuote> {
  const [dataset, algorithm, environments, account] = await Promise.all([
    getNodeComputeAsset(datasetDid),
    getNodeComputeAsset(algorithmDid),
    getNodeEnvironments(),
    walletAccount(signer)
  ])
  if (
    dataset.metadata.type !== 'dataset' ||
    algorithm.metadata.type !== 'algorithm'
  )
    throw new Error(
      'Select a dataset DID and an algorithm DID in the corresponding fields.'
    )
  const assets: [NodeComputeAsset, NodeComputeAsset] = [dataset, algorithm]
  if (
    assets.some((asset) => ![0, 4].includes(asset.indexedMetadata?.nft?.state))
  )
    throw new Error('The dataset or algorithm is unavailable for consumption.')
  const room = environments.find(
    (environment) => environment.id === environmentId
  )
  if (!room || !isPaidNodeRoom(room))
    throw new Error('This room does not accept paid compute on OP Sepolia.')
  if (
    !Number.isInteger(duration) ||
    duration < room.minJobDuration ||
    duration > room.maxJobDuration
  )
    throw new Error(
      `Duration must be between ${room.minJobDuration} and ${room.maxJobDuration} seconds.`
    )
  const token = room.fees[OP_SEPOLIA][0].feeToken
  const plan: NodeComputePlan = {
    environment: room.id,
    maxJobDuration: duration,
    queueMaxWaitTime: 0,
    resources: room.resources
      .filter(({ min }) => min > 0)
      .map(({ id, min }) => ({ id, amount: min })),
    datasets: [
      { documentId: dataset.id, serviceId: computeService(dataset).id }
    ],
    algorithm: {
      documentId: algorithm.id,
      serviceId: computeService(algorithm).id
    }
  }
  const checkoutKey = [
    'cliox-paid',
    account.toLowerCase(),
    room.id,
    dataset.id,
    plan.datasets[0].serviceId,
    algorithm.id,
    plan.algorithm.serviceId
  ].join(':')
  await validateNodeComputeFiles(assets)
  const orders = await readOrders(readCheckout(checkoutKey), signer)
  return requestQuote(assets, plan, token, account, signer, checkoutKey, orders)
}

function ensurePrice(
  reviewed: NodePaidComputeQuote,
  fresh: NodePaidComputeQuote
) {
  const { payment } = fresh
  if (
    payment.minLockSeconds !== reviewed.payment.minLockSeconds ||
    BigNumber.from(payment.amount).gt(reviewed.payment.amount) ||
    fresh.deposit.amount.gt(reviewed.deposit.amount)
  )
    throw new Error(
      'The compute quote changed. Review the updated price before paying.'
    )
  fresh.orders.forEach((order, index) => {
    const caps = totals(orderCosts(reviewed.orders[index]))
    for (const [token, amount] of totals(orderCosts(order))) {
      if (amount.gt(caps.get(token) || constants.Zero))
        throw new Error(
          `The price for ${order.name} changed. Review the updated quote before paying.`
        )
    }
  })
}

async function waitForPayment(
  tx: providers.TransactionResponse,
  remember?: (hash: string) => void
): Promise<string> {
  remember?.(tx.hash)
  try {
    const receipt = await tx.wait()
    if (receipt.status !== 1) throw new Error('Payment transaction reverted.')
    return receipt.transactionHash
  } catch (error) {
    if (error.code === 'TRANSACTION_REPLACED' && error.cancelled)
      remember?.(undefined)
    if (
      error.code !== 'TRANSACTION_REPLACED' ||
      error.cancelled ||
      error.receipt?.status !== 1
    )
      throw error
    remember?.(error.receipt.transactionHash)
    return error.receipt.transactionHash
  }
}

async function approveCosts(
  signer: Signer,
  owner: string,
  spender: string,
  costs: Amount[]
) {
  for (const [address, amount] of totals(costs)) {
    const token = new Contract(address, tokenAbi, signer)
    if ((await token.allowance(owner, spender)).lt(amount))
      await waitForPayment(await token.approve(spender, amount))
  }
}

async function placeOrder(
  order: OrderQuote,
  signer: Signer,
  account: string,
  payee: string,
  remember: (hash: string) => void
) {
  if (order.validOrder && !order.providerFee) return order.validOrder
  const contract = new Contract(order.datatoken, erc20.abi, signer)
  const config = getOceanConfig(OP_SEPOLIA)
  await approveCosts(signer, account, order.datatoken, orderCosts(order))
  if (order.validOrder) {
    const receipt = await signer.provider.getTransactionReceipt(
      order.validOrder
    )
    if (!receipt || receipt.status !== 1)
      throw new Error(`The existing order for ${order.name} has not confirmed.`)
    const reuseTopic = contract.interface.getEventTopic('OrderReused')
    const priorReuse = receipt.logs.find(
      (log) =>
        sameAddress(log.address, order.datatoken) &&
        log.topics[0] === reuseTopic
    )
    const original = priorReuse
      ? contract.interface.parseLog(priorReuse).args[0]
      : order.validOrder
    return waitForPayment(
      await contract.reuseOrder(original, order.providerFee),
      remember
    )
  }
  const params = {
    consumer: payee,
    serviceIndex: order.serviceIndex,
    _providerFee: order.providerFee,
    _consumeMarketFee: {
      consumeMarketFeeAddress: marketFeeAddress,
      consumeMarketFeeToken: order.consumeCost.token,
      consumeMarketFeeAmount: order.consumeCost.amount
    }
  }
  const tx =
    order.purchase?.type === 'fixed'
      ? await contract.buyFromFreAndOrder(params, {
          exchangeContract: config.fixedRateExchangeAddress,
          exchangeId: order.purchase.exchangeId,
          maxBaseTokenAmount: order.purchase.price.amount,
          swapMarketFee: swapFee(),
          marketFeeAddress
        })
      : order.purchase?.type === 'free'
      ? await contract.buyFromDispenserAndOrder(params, config.dispenserAddress)
      : await contract.startOrder(
          params.consumer,
          params.serviceIndex,
          params._providerFee,
          params._consumeMarketFee
        )
  return waitForPayment(tx, remember)
}

async function checkBalances(quote: NodePaidComputeQuote, signer: Signer) {
  for (const [address, amount] of totals([
    ...quote.orders.flatMap(orderCosts),
    quote.deposit
  ])) {
    const token = new Contract(address, tokenAbi, signer)
    if ((await token.balanceOf(quote.account)).lt(amount))
      throw new Error(
        `Your wallet has insufficient ${await token.symbol()} to cover this quote.`
      )
  }
  if ((await signer.getBalance()).isZero())
    throw new Error('Your wallet needs OP Sepolia ETH for gas.')
}

async function prepareEscrow(
  quote: NodePaidComputeQuote,
  signer: Signer,
  progress: (message: string) => void,
  remember: (hash: string) => void
) {
  const { payment, account } = quote
  const escrow = new Contract(escrowAddress, escrowAbi, signer)
  const [funds, auths, block] = await Promise.all([
    escrow.getUserFunds(account, payment.token),
    escrow.getAuthorizations(payment.token, account, payment.payee),
    signer.provider.getBlock('latest')
  ])
  const cost = BigNumber.from(payment.amount)
  const expires = block.timestamp + payment.minLockSeconds
  const auth = auths[0]
  const canUse =
    auth &&
    auth.maxLockCounts.gt(auth.currentLocks) &&
    auth.currentLocks.isZero() &&
    auth.maxLockedAmount.eq(cost) &&
    auth.maxLockSeconds.gte(payment.minLockSeconds) &&
    (auth.expiryTimestamp.isZero() || auth.expiryTimestamp.gt(expires))
  if (!canUse && auth?.currentLocks.gt(0))
    throw new Error(
      'An existing escrow lock is active. Wait for the active compute job to settle.'
    )
  if (funds.available.lt(cost)) {
    const deposit = cost.sub(funds.available)
    if (deposit.gt(quote.deposit.amount))
      throw new Error(
        'Your available escrow balance changed. Review the updated quote.'
      )
    progress(
      'Approve the token and confirm the compute escrow deposit in your wallet.'
    )
    await approveCosts(signer, account, escrowAddress, [
      { token: payment.token, amount: deposit }
    ])
    await waitForPayment(await escrow.deposit(payment.token, deposit), remember)
  }
  if (!canUse) {
    progress('Authorize AgrospAI to reserve the quoted amount for one job.')
    await waitForPayment(
      await escrow.authorize(
        payment.token,
        payment.payee,
        cost,
        payment.minLockSeconds,
        1,
        expires + 900
      ),
      remember
    )
  }
}

async function submitPaidCompute(
  reviewed: NodePaidComputeQuote,
  signer: Signer,
  progress: (message: string) => void
) {
  const account = await walletAccount(signer)
  if (!sameAddress(account, reviewed.account))
    throw new Error('The wallet changed. Review the quote again.')
  const { checkoutKey: key, assets, plan, payment } = reviewed
  const checkout = readCheckout(key) || {
    id: utils.hexlify(utils.randomBytes(16)),
    orders: {}
  }
  if (checkout.launch) {
    const jobs = await getNodeJobs(account)
    const started = jobs.find(
      (job) =>
        job.jobId === checkout.launch ||
        job.metadata?.clioxCheckoutId === checkout.id
    )
    if (!started)
      throw new Error(
        'A paid start request was already sent. Check AgrospAI job history before sending another payment.'
      )
    if (checkout.launch === 'submitting') {
      checkout.launch = started.jobId
      saveCheckout(key, checkout)
      return started
    }
    if (started.jobId === checkout.launch && !isNodeJobTerminal(started))
      return started
    delete checkout.launch
    checkout.id = utils.hexlify(utils.randomBytes(16))
  }
  const orderIds = await readOrders(checkout, signer)
  const quote = await requestQuote(
    assets,
    plan,
    payment.token,
    account,
    signer,
    key,
    orderIds
  )
  ensurePrice(reviewed, quote)
  await checkBalances(quote, signer)
  saveCheckout(key, checkout)

  const ordered: NodeComputeInput[] = []
  for (const order of quote.orders) {
    if (!order.validOrder || order.providerFee)
      progress(`Confirm the asset order for ${order.name} in your wallet.`)
    const remember = (hash: string) => {
      checkout.orders[order.input.documentId] = hash
      saveCheckout(key, checkout)
    }
    const transferTxId = await placeOrder(
      order,
      signer,
      account,
      payment.payee,
      remember
    )
    remember(transferTxId)
    ordered.push({ ...order.input, transferTxId })
  }

  progress('Checking the confirmed asset orders with AgrospAI…')
  const confirmed = await requestQuote(
    assets,
    plan,
    payment.token,
    account,
    signer,
    key,
    checkout.orders
  )
  if (confirmed.orders.some((order) => !order.validOrder || order.providerFee))
    throw new Error(
      'AgrospAI has not accepted both orders yet. Review the quote again before starting compute.'
    )
  ensurePrice(reviewed, confirmed)
  await prepareEscrow(confirmed, signer, progress, (hash) => {
    checkout.escrowTx = hash
    saveCheckout(key, checkout)
  })
  progress('Confirm the paid compute request in your wallet.')
  const signature = await signedCommand(signer, 'startCompute')
  checkout.launch = 'submitting'
  saveCheckout(key, checkout)
  let result: NodeJob | NodeJob[]
  try {
    result = await postNodeCompute('compute', {
      ...plan,
      datasets: [ordered[0]],
      algorithm: ordered[1],
      payment: { chainId: OP_SEPOLIA, token: payment.token },
      metadata: {
        clioxChainId: OP_SEPOLIA,
        clioxDatasetDids: ordered[0].documentId,
        clioxAlgorithmDid: ordered[1].documentId,
        clioxCheckoutId: checkout.id
      },
      ...signature
    })
  } catch (error) {
    if (
      error instanceof NodeHttpError &&
      error.status >= 400 &&
      error.status < 500 &&
      ![408, 409, 429].includes(error.status)
    ) {
      delete checkout.launch
      saveCheckout(key, checkout)
    }
    throw error
  }
  const job = Array.isArray(result) ? result[0] : result
  if (!job?.jobId)
    throw new Error(
      'AgrospAI did not return a job ID. Check job history before retrying.'
    )
  checkout.launch = job.jobId
  saveCheckout(key, checkout)
  return job
}

export async function startNodePaidCompute(
  reviewed: NodePaidComputeQuote,
  signer: Signer,
  progress: (message: string) => void
): Promise<NodeJob> {
  const start = () => submitPaidCompute(reviewed, signer, progress)
  if (typeof navigator !== 'undefined' && navigator.locks)
    return navigator.locks.request(
      `cliox-paid:${reviewed.account.toLowerCase()}`,
      start
    )
  return start()
}
