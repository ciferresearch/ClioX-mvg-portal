import axios from 'axios'
import {
  getAsset,
  getMarketplaceAsset,
  getOceanNodeAlgorithms,
  getOceanNodeAsset
} from '.'
import { transformAssetToAssetSelection } from '../assetConvertor'

jest.mock('axios')
jest.mock('../../../app.config', () => ({
  ...jest.requireActual('../../../app.config'),
  clioxNodeUrl: 'https://node.cliox.org',
  metadataEncryptionNodeUrl: 'https://cliox-node.test',
  metadataCacheUri: 'https://legacy-cache.test'
}))
const did = `did:op:${'a'.repeat(64)}`
beforeEach(() => jest.clearAllMocks())

test('lists Node algorithms and retains checked permissions for the same compute provider', async () => {
  const endpoint = 'https://ocean-node.agrospai.udl.cat'
  const document = {
    id: did,
    chainId: 11155420,
    metadata: { type: 'algorithm', name: 'Enron algorithm' },
    services: [{ type: 'compute', serviceEndpoint: endpoint }],
    indexedMetadata: { stats: [{ prices: [{ price: '0' }] }] }
  }
  const another = (letter: string) => `did:op:${letter.repeat(64)}`
  ;(axios.post as jest.Mock).mockResolvedValue({
    data: [
      {
        hits: [
          { document },
          { document },
          { document: { ...document, id: another('b'), chainId: 32456 } },
          {
            document: {
              ...document,
              id: another('c'),
              metadata: { type: 'dataset' }
            }
          },
          {
            document: {
              ...document,
              id: another('d'),
              services: [
                { type: 'compute', serviceEndpoint: 'https://other.test' }
              ]
            }
          }
        ]
      }
    ]
  })
  const candidates = await getOceanNodeAlgorithms()
  const trusted = {
    did,
    filesChecksum: 'files',
    containerSectionChecksum: 'image'
  }
  const selection = await transformAssetToAssetSelection(
    endpoint + '/',
    candidates,
    undefined,
    [trusted]
  )
  expect(selection).toMatchObject([{ did, checked: true, price: 0 }])
  expect(axios.post).toHaveBeenCalledTimes(1)
  expect(axios.post).toHaveBeenCalledWith(
    'https://node.cliox.org/api/aquarius/assets/metadata/query',
    expect.any(Object),
    expect.any(Object)
  )
})

test('reports a Node search failure instead of showing an empty algorithm list', async () => {
  ;(axios.post as jest.Mock).mockRejectedValue(new Error('Node unavailable'))
  await expect(getOceanNodeAlgorithms()).rejects.toThrow('Node unavailable')
})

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
