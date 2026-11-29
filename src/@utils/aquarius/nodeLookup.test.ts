import axios from 'axios'
import { getAsset, getMarketplaceAsset, getOceanNodeAsset } from '.'

jest.mock('axios')
jest.mock('../../../app.config', () => ({
  ...jest.requireActual('../../../app.config'),
  clioxNodeUrl: 'https://node.cliox.org',
  metadataEncryptionNodeUrl: 'https://cliox-node.test',
  metadataCacheUri: 'https://legacy-cache.test'
}))
const did = `did:op:${'a'.repeat(64)}`
beforeEach(() => jest.clearAllMocks())

test('retrieves an exact DID from the configured ClioX Node', async () => {
  ;(axios.get as jest.Mock).mockResolvedValue({
    status: 200,
    data: { id: did }
  })
  await expect(getOceanNodeAsset(did)).resolves.toEqual({ id: did })
  expect(axios.get).toHaveBeenCalledWith(
    `https://node.cliox.org/api/aquarius/assets/ddo/${did}`,
    { cancelToken: undefined }
  )
})

test('does not silently fall back to the legacy cache when ClioX returns 404', async () => {
  ;(axios.get as jest.Mock).mockRejectedValue(new Error('ClioX 404'))
  await expect(getOceanNodeAsset(did)).rejects.toThrow('ClioX 404')
  expect(axios.get).toHaveBeenCalledTimes(1)
})

test('rejects a response for another DID', async () => {
  ;(axios.get as jest.Mock).mockResolvedValue({
    status: 200,
    data: { id: 'different' }
  })
  await expect(getOceanNodeAsset(did)).rejects.toThrow('requested asset')
})

test('uses Clio-X Node for marketplace assets without rewriting the service endpoint', async () => {
  const services = [{ serviceEndpoint: 'https://provider.agrospai.udl.cat' }]
  ;(axios.get as jest.Mock).mockResolvedValue({
    status: 200,
    data: { id: did, chainId: 11155420, services }
  })
  await expect(getMarketplaceAsset(did)).resolves.toMatchObject({ services })
  expect(axios.get).toHaveBeenCalledTimes(1)
  expect(axios.get).toHaveBeenCalledWith(
    `https://node.cliox.org/api/aquarius/assets/ddo/${did}`,
    expect.any(Object)
  )
})

test('uses a configured OP Sepolia metadata node when the primary returns a legacy asset', async () => {
  ;(axios.get as jest.Mock)
    .mockResolvedValueOnce({ status: 200, data: { id: did, chainId: 32456 } })
    .mockResolvedValueOnce({
      status: 200,
      data: { id: did, chainId: 11155420 }
    })
  await expect(getMarketplaceAsset(did)).resolves.toEqual({
    id: did,
    chainId: 11155420
  })
  expect(axios.get).toHaveBeenLastCalledWith(
    `https://cliox-node.test/api/aquarius/assets/ddo/${did}`,
    expect.any(Object)
  )
})

test('displays the indexed OCEAN price of a fixed-price asset', async () => {
  ;(axios.get as jest.Mock).mockResolvedValue({
    status: 200,
    data: {
      id: did,
      chainId: 11155420,
      stats: { price: { value: 0, tokenSymbol: 'FREE' } },
      indexedMetadata: {
        stats: [
          {
            prices: [
              {
                type: 'fixedrate',
                price: '2.5',
                token: '0xf26c6C93f9f1d725e149d95f8E7B2334a406aD10'
              }
            ]
          }
        ]
      }
    }
  })
  await expect(getMarketplaceAsset(did)).resolves.toMatchObject({
    stats: { price: { value: 2.5, tokenSymbol: 'OCEAN' } }
  })
})

test('does not expose legacy chains through Marketplace asset details', async () => {
  ;(axios.get as jest.Mock).mockResolvedValue({
    status: 200,
    data: { id: did, chainId: 32456 }
  })
  await expect(getMarketplaceAsset(did)).resolves.toBeUndefined()
})

test('keeps the existing lookup entry point used by Use Cases', async () => {
  ;(axios.get as jest.Mock).mockResolvedValue({
    status: 200,
    data: { id: did }
  })
  await getAsset(did, undefined)
  expect(axios.get).toHaveBeenCalledTimes(1)
  expect(axios.get).toHaveBeenCalledWith(
    `https://cliox-node.test/api/aquarius/assets/ddo/${did}`,
    expect.any(Object)
  )
})
