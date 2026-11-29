import axios from 'axios'
import { BigNumber, constants, ContractTransaction, utils } from 'ethers'
import { NftFactory } from '@oceanprotocol/lib'
import factoryArtifact from '@oceanprotocol/contracts/artifacts/contracts/ERC721Factory.sol/ERC721Factory.json'
import { getOceanConfig } from '@utils/ocean'
import { FormPublishData } from './_types'
import {
  createTokensAndPricing,
  getCreatedTokens,
  getPublishTransactionError
} from './_utils'

jest.mock('axios')
jest.mock('@oceanprotocol/lib', () => ({
  ...jest.requireActual('@oceanprotocol/lib'),
  getTokenDecimals: jest.fn().mockResolvedValue(18)
}))

const wallet = '0x0000000000000000000000000000000000000001'
const config = getOceanConfig(11155420)
const values = {
  user: { chainId: 11155420 },
  pricing: { type: 'free' },
  metadata: { nft: { name: 'Dataset', symbol: 'DATA' } },
  services: [{ dataTokenOptions: { name: 'Data Token', symbol: 'DT' } }]
} as FormPublishData

function createFactory(
  balance = '1',
  method = 'createNftWithErc20WithDispenser'
) {
  const send = jest.fn()
  const estimate = jest.fn().mockResolvedValue(BigNumber.from(100000))
  const factory = {
    signer: {
      getAddress: jest.fn().mockResolvedValue(wallet),
      getChainId: jest.fn().mockResolvedValue(11155420),
      getBalance: jest.fn().mockResolvedValue(utils.parseEther(balance))
    },
    contract: {
      estimateGas: { [method]: estimate },
      [method]: send
    }
  } as unknown as NftFactory

  return { factory, send, estimate }
}

beforeEach(() => {
  jest.clearAllMocks()
  ;(axios.get as jest.Mock).mockResolvedValue({
    data: { chainIds: [11155420] }
  })
})

test('preserves the wallet rejection instead of substituting a null transaction', async () => {
  const { factory, send } = createFactory()
  const error = Object.assign(new Error('User denied transaction'), {
    code: 4001
  })
  send.mockRejectedValue(error)

  await expect(
    createTokensAndPricing(values, wallet, config, factory)
  ).rejects.toBe(error)
  expect(send).toHaveBeenCalledTimes(1)
  expect(getPublishTransactionError(error)).toMatch(/approve it in your wallet/)
})

test('checks native OP Sepolia gas funds before sending', async () => {
  const { factory, send } = createFactory('0')
  await expect(
    createTokensAndPricing(values, wallet, config, factory)
  ).rejects.toThrow(/needs OP Sepolia ETH for gas/)
  expect(send).not.toHaveBeenCalled()
})

test('passes factory amounts in contract units and returns the submitted transaction', async () => {
  const { factory, send, estimate } = createFactory()
  const tx = { hash: '0x1234' }
  send.mockResolvedValue(tx)
  await expect(
    createTokensAndPricing(values, wallet, config, factory)
  ).resolves.toBe(tx)
  expect(estimate).toHaveBeenCalledWith(
    expect.objectContaining({ owner: wallet }),
    expect.objectContaining({ strings: ['Data Token', 'DT'] }),
    expect.objectContaining({
      dispenserAddress: config.dispenserAddress,
      maxBalance: utils.parseEther('1').toString()
    })
  )
  expect(send).toHaveBeenCalledWith(...estimate.mock.calls[0], {
    gasLimit: BigNumber.from(120000)
  })
})

test('publishes fixed pricing in OCEAN through the fixed rate factory method', async () => {
  const { factory, estimate, send } = createFactory(
    '1',
    'createNftWithErc20WithFixedRate'
  )
  const tx = { hash: '0xf1' }
  send.mockResolvedValue(tx)
  await expect(
    createTokensAndPricing(
      { ...values, pricing: { ...values.pricing, type: 'fixed', price: 2.5 } },
      wallet,
      config,
      factory
    )
  ).resolves.toBe(tx)
  expect(estimate.mock.calls[0][2]).toMatchObject({
    fixedPriceAddress: config.fixedRateExchangeAddress,
    addresses: [
      config.oceanTokenAddress,
      wallet,
      expect.any(String),
      constants.AddressZero
    ],
    uints: [18, 18, utils.parseEther('2.5'), expect.any(BigNumber), 1]
  })
  expect(send).toHaveBeenCalledWith(...estimate.mock.calls[0], {
    gasLimit: BigNumber.from(120000)
  })
})

test('recovers token addresses from a sped-up transaction receipt', async () => {
  const factory = { interface: new utils.Interface(factoryArtifact.abi) }
  const nftAddress = '0x0000000000000000000000000000000000000002'
  const datatokenAddress = '0x0000000000000000000000000000000000000003'
  const address = config.nftFactoryAddress
  const logs = [
    factory.interface.encodeEventLog('NFTCreated', [
      nftAddress,
      constants.AddressZero,
      'Dataset',
      wallet,
      'DATA',
      '',
      true,
      wallet
    ]),
    factory.interface.encodeEventLog('TokenCreated', [
      datatokenAddress,
      constants.AddressZero,
      'Data Token',
      'DT',
      1000,
      wallet
    ])
  ].map((log) => ({ ...log, address }))
  const tx = {
    to: address,
    wait: jest.fn().mockRejectedValue({
      code: 'TRANSACTION_REPLACED',
      cancelled: false,
      receipt: { status: 1, transactionHash: '0x5678', logs }
    })
  }
  await expect(
    getCreatedTokens(
      tx as unknown as ContractTransaction,
      factory as NftFactory['contract']
    )
  ).resolves.toEqual({
    erc721Address: nftAddress,
    datatokenAddress,
    txHash: '0x5678'
  })
})
