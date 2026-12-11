import { BigNumber, Contract, Signer, constants, utils } from 'ethers'
import { getOceanConfig } from './ocean'
import {
  AGROSPAI_NODE,
  postNodeCompute,
  getNodeComputeAsset,
  getNodeEnvironments,
  getNodeJobs,
  validateNodeComputeFiles
} from './nodeCompute'
import {
  orderNodePaidAsset,
  prepareNodePaidCompute,
  startNodePaidCompute
} from './nodePaidCompute'

jest.mock('ethers', () => ({
  ...jest.requireActual('ethers'),
  Contract: jest.fn()
}))
jest.mock('./nodeCompute', () => ({
  ...jest.requireActual('./nodeCompute'),
  postNodeCompute: jest.fn(),
  getNodeComputeAsset: jest.fn(),
  getNodeEnvironments: jest.fn(),
  getNodeJobs: jest.fn(),
  validateNodeComputeFiles: jest.fn()
}))

const account = '0x1111111111111111111111111111111111111111'
const datasetToken = '0x2222222222222222222222222222222222222222'
const algorithmToken = '0x3333333333333333333333333333333333333333'
const paymentToken = '0x4444444444444444444444444444444444444444'
const escrow = '0x8bA04715B1b210f710426b21A29887EEd4EA6751'
const config = getOceanConfig(11155420)
const datasetDid = 'did:op:' + '1'.repeat(64)
const algorithmDid = 'did:op:' + '2'.repeat(64)
const exchangeId = '0x' + '0a'.repeat(32)
const datasetOrder = '0x' + '0b'.repeat(32)
const algorithmOrder = '0x' + '0c'.repeat(32)
const txHash = '0x' + '0d'.repeat(32)
const fiveEur = BigNumber.from(5000000)
const gas = utils.parseEther('1')
const price = utils.parseEther('2.5')
const zero = constants.Zero
const successTx = (hash = txHash) => ({
  hash,
  wait: jest.fn().mockResolvedValue({ status: 1, transactionHash: hash })
})
const getTransactionReceipt = jest.fn(async (hash: string) => ({
  status: 1,
  transactionHash: hash
}))
const signed = jest.fn().mockResolvedValue('signature')
const signer = {
  provider: {
    getTransactionReceipt,
    getBlock: async () => ({ timestamp: 100000 })
  },
  getChainId: async () => 11155420,
  getAddress: async () => account,
  getBalance: async () => gas,
  signMessage: signed
} as unknown as Signer

function asset(type: 'dataset' | 'algorithm') {
  const isDataset = type === 'dataset'
  const datatokenAddress = isDataset ? datasetToken : algorithmToken
  const service = {
    id: type,
    type: 'compute',
    datatokenAddress,
    serviceEndpoint: AGROSPAI_NODE
  }
  return {
    id: isDataset ? datasetDid : algorithmDid,
    chainId: 11155420,
    metadata: { name: isDataset ? 'Enron dataset' : 'Classifier', type },
    services: isDataset
      ? [{ ...service, id: 'other-service', type: 'access' }, service]
      : [service],
    indexedMetadata: {
      nft: { state: 0 },
      stats: [
        {
          datatokenAddress,
          prices: [
            isDataset
              ? {
                  type: 'fixedrate',
                  price: '2.5',
                  exchangeId,
                  contract: config.fixedRateExchangeAddress
                }
              : {
                  type: 'dispenser',
                  price: '0',
                  contract: config.dispenserAddress
                }
          ]
        }
      ]
    }
  }
}
const buy = jest.fn(async () => successTx(datasetOrder))
const existingDatasetBalance = jest.fn(async () => zero)
const orderExistingDatatoken = jest.fn(async () => successTx(datasetOrder))
const dispense = jest.fn(async () => successTx(algorithmOrder))
const approve = jest.fn(async () => successTx())
const deposit = jest.fn(async () => successTx())
const authorize = jest.fn(async () => successTx())
const available = jest.fn(async () => ({ available: zero }))
const freshPrice = jest.fn(async () => ({ baseTokenAmount: price }))
const providerFee = {
  providerFeeAddress: config.providerAddress,
  providerFeeToken: paymentToken,
  providerFeeAmount: '0'
}
const initRow = ({ documentId, serviceId, transferTxId }) => ({
  did: documentId,
  serviceId,
  datatoken: documentId === datasetDid ? datasetToken : algorithmToken,
  chainId: 11155420,
  consumerAddress: config.providerAddress,
  validOrder: transferTxId || false,
  providerFee: transferTxId ? undefined : providerFee
})
const paidJob = { jobId: 'engine-paid-job', status: 1, statusText: 'Queued' }

beforeEach(() => {
  jest.clearAllMocks()
  localStorage.clear()
  available.mockResolvedValue({ available: zero })
  existingDatasetBalance.mockResolvedValue(zero)
  ;(getNodeComputeAsset as jest.Mock).mockImplementation(async (did) =>
    asset(did === datasetDid ? 'dataset' : 'algorithm')
  )
  ;(getNodeEnvironments as jest.Mock).mockResolvedValue([
    {
      id: 'room',
      description: 'AgrospAI CPU',
      maxJobs: 2,
      minJobDuration: 60,
      maxJobDuration: 3600,
      fees: { 11155420: [{ feeToken: paymentToken }] },
      resources: [
        { id: 'cpu', min: 1, max: 2 },
        { id: 'gpu', min: 0, max: 0 }
      ]
    }
  ])
  ;(postNodeCompute as jest.Mock).mockImplementation(async (endpoint, body) =>
    endpoint === 'initializeCompute'
      ? {
          payment: {
            amount: fiveEur.toString(),
            token: paymentToken,
            chainId: 11155420,
            escrowAddress: escrow,
            payee: config.providerAddress,
            minLockSeconds: 3900
          },
          datasets: body.datasets.map(initRow),
          algorithm: initRow(body.algorithm)
        }
      : [paidJob]
  )
  ;(Contract as unknown as jest.Mock).mockImplementation((address: string) => {
    if ([datasetToken, algorithmToken].includes(address))
      return {
        getId: async () => 2,
        balanceOf:
          address === datasetToken ? existingDatasetBalance : async () => zero,
        getPublishingMarketFee: async () => [
          constants.AddressZero,
          constants.AddressZero,
          zero
        ],
        buyFromFreAndOrder: buy,
        startOrder: orderExistingDatatoken,
        buyFromDispenserAndOrder: dispense
      }
    if (address === config.fixedRateExchangeAddress)
      return {
        getExchange: async () => ({
          active: true,
          datatoken: datasetToken,
          dtSupply: gas,
          baseToken: config.oceanTokenAddress
        }),
        getAllowedSwapper: async () => constants.AddressZero,
        calcBaseInGivenOutDT: freshPrice
      }
    if (address === config.dispenserAddress)
      return {
        status: async () => ({
          active: true,
          maxTokens: gas,
          isMinter: true,
          allowedSwapper: constants.AddressZero
        })
      }
    if (address === escrow)
      return {
        getUserFunds: available,
        getAuthorizations: async () => [],
        deposit,
        authorize
      }
    return {
      balanceOf: async () => utils.parseEther('100'),
      allowance: async () => zero,
      approve,
      symbol: async () => (address === paymentToken ? 'devEURAU' : 'OCEAN'),
      decimals: async () => (address === paymentToken ? 6 : 18)
    }
  })
})

const review = () =>
  prepareNodePaidCompute(datasetDid, algorithmDid, 'room', 300, signer)

test('quotes the on-chain asset price and the separate escrow fee without sending transactions', async () => {
  const quote = await review()
  expect(validateNodeComputeFiles).toHaveBeenCalledTimes(1)
  expect(quote.charges).toEqual([
    {
      assetDid: datasetDid,
      label: 'Enron dataset',
      amount: '2.5',
      symbol: 'credit'
    },
    { label: 'Maximum compute fee', amount: '5.0', symbol: 'devEURAU' },
    { label: 'New escrow deposit', amount: '5.0', symbol: 'devEURAU' }
  ])
  expect(postNodeCompute).toHaveBeenCalledWith(
    'initializeCompute',
    expect.objectContaining({
      consumerAddress: account,
      payment: {
        chainId: 11155420,
        token: paymentToken,
        resources: [{ id: 'cpu', amount: 1 }]
      }
    })
  )
  for (const send of [signed, buy, dispense, approve, deposit, authorize])
    expect(send).not.toHaveBeenCalled()
})

test('orders both assets, deposits the shortfall, and submits the confirmed order hashes', async () => {
  const quote = await review()
  await expect(startNodePaidCompute(quote, signer, jest.fn())).resolves.toEqual(
    paidJob
  )
  expect(buy).toHaveBeenCalledWith(
    expect.objectContaining({
      consumer: config.providerAddress,
      serviceIndex: 1
    }),
    expect.objectContaining({ exchangeId, maxBaseTokenAmount: price })
  )
  expect(dispense).toHaveBeenCalledWith(
    expect.objectContaining({
      consumer: config.providerAddress,
      serviceIndex: 0
    }),
    config.dispenserAddress
  )
  expect(approve).toHaveBeenCalledWith(datasetToken, price)
  expect(deposit).toHaveBeenCalledWith(paymentToken, fiveEur)
  expect(authorize).toHaveBeenCalledWith(
    paymentToken,
    config.providerAddress,
    fiveEur,
    3900,
    1,
    104800
  )
  expect(postNodeCompute).toHaveBeenLastCalledWith(
    'compute',
    expect.objectContaining({
      datasets: [
        {
          documentId: datasetDid,
          serviceId: 'dataset',
          transferTxId: datasetOrder
        }
      ],
      algorithm: {
        documentId: algorithmDid,
        serviceId: 'algorithm',
        transferTxId: algorithmOrder
      },
      payment: { chainId: 11155420, token: paymentToken },
      consumerAddress: account,
      signature: 'signature'
    })
  )
  expect(JSON.parse(localStorage.getItem(quote.checkoutKey)).launch).toBe(
    paidJob.jobId
  )
})

test('orders only the selected asset and reuses that order for compute', async () => {
  const quote = await review()
  await expect(
    orderNodePaidAsset(quote, datasetDid, signer, jest.fn())
  ).resolves.toBe(datasetOrder)
  expect(buy).toHaveBeenCalledTimes(1)
  expect(approve).toHaveBeenCalledWith(datasetToken, price)
  expect(dispense).not.toHaveBeenCalled()
  expect(deposit).not.toHaveBeenCalled()
  expect(authorize).not.toHaveBeenCalled()
  expect(signed).not.toHaveBeenCalled()
  expect(postNodeCompute).not.toHaveBeenCalledWith('compute', expect.anything())

  localStorage.removeItem(quote.checkoutKey)
  const revisedQuote = await review()
  expect(
    revisedQuote.charges.some(({ label }) => label === 'Enron dataset')
  ).toBe(false)
  await startNodePaidCompute(revisedQuote, signer, jest.fn())
  expect(buy).toHaveBeenCalledTimes(1)
  expect(postNodeCompute).toHaveBeenLastCalledWith(
    'compute',
    expect.objectContaining({
      datasets: [expect.objectContaining({ transferTxId: datasetOrder })]
    })
  )
})

test('uses a datatoken already held in the connected wallet without charging the asset price again', async () => {
  existingDatasetBalance.mockResolvedValue(gas)
  const quote = await review()
  expect(quote.charges.some(({ label }) => label === 'Enron dataset')).toBe(
    false
  )
  await startNodePaidCompute(quote, signer, jest.fn())
  expect(orderExistingDatatoken).toHaveBeenCalledWith(
    config.providerAddress,
    1,
    providerFee,
    expect.any(Object)
  )
  expect(buy).not.toHaveBeenCalled()
})

test('stops before payment when a price changes after review', async () => {
  const quote = await review()
  freshPrice.mockResolvedValueOnce({ baseTokenAmount: price.add(1) })
  await expect(startNodePaidCompute(quote, signer, jest.fn())).rejects.toThrow(
    /changed/
  )
  expect(approve).not.toHaveBeenCalled()
  expect(buy).not.toHaveBeenCalled()
})

test('resumes confirmed orders and reuses already-deposited escrow funds', async () => {
  const quote = await review()
  localStorage.setItem(
    quote.checkoutKey,
    JSON.stringify({
      id: 'checkout',
      orders: { [datasetDid]: datasetOrder }
    })
  )
  available.mockResolvedValue({ available: fiveEur })
  const resumed = await review()
  await startNodePaidCompute(resumed, signer, jest.fn())
  expect(buy).not.toHaveBeenCalled()
  expect(deposit).not.toHaveBeenCalled()
  expect(dispense).toHaveBeenCalledTimes(1)
  expect(postNodeCompute).toHaveBeenLastCalledWith(
    'compute',
    expect.objectContaining({
      datasets: [expect.objectContaining({ transferTxId: datasetOrder })]
    })
  )
})

test('does not start or pay again if the previous start result is unknown', async () => {
  const quote = await review()
  localStorage.setItem(
    quote.checkoutKey,
    JSON.stringify({
      id: 'checkout',
      orders: {},
      launch: 'submitting'
    })
  )
  jest.mocked(getNodeJobs).mockResolvedValue([])
  await expect(startNodePaidCompute(quote, signer, jest.fn())).rejects.toThrow(
    /request was already sent/
  )
  expect(buy).not.toHaveBeenCalled()
  expect(signed).not.toHaveBeenCalled()
})
