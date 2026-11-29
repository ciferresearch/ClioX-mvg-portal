import {
  Config,
  DDO,
  generateDid,
  DispenserCreationParams,
  generateDtName,
  getTokenDecimals,
  getHash,
  LoggerInstance,
  NftCreateData,
  NftFactory,
  ZERO_ADDRESS,
  ConsumerParameter,
  Metadata,
  Service,
  Credentials
} from '@oceanprotocol/lib'
import { mapTimeoutStringToSeconds, normalizeFile } from '@utils/ddo'
import { generateNftCreateData } from '@utils/nft'
import { getEncryptedFiles } from '@utils/provider'
import slugify from 'slugify'
import { algorithmContainerPresets } from './_constants'
import {
  FormConsumerParameter,
  FormPublishData,
  MetadataAlgorithmContainer
} from './_types'
import {
  marketFeeAddress,
  publisherMarketOrderFee,
  publisherMarketFixedSwapFee,
  defaultDatatokenTemplateIndex,
  customProviderUrl,
  defaultTermsAndConditionsUrl,
  complianceApiVersion,
  complianceUri,
  allowedGaiaXRegistryDomains,
  assetTitlePrefix,
  assetTitleSeparator
} from '../../../app.config'
import { getMetadataEncryptionNodeUrl } from '@utils/oceanNode'
import { sanitizeUrl } from '@utils/url'
import { getContainerChecksum } from '@utils/docker'
import axios from 'axios'
import { ServiceCredential } from 'src/@types/gaia-x/2210/ServiceCredential'
import { parseEther, parseUnits } from 'ethers/lib/utils'
import Decimal from 'decimal.js'
import { OCEAN_DISPLAY_SYMBOL } from '@utils/tokenDisplay'
import { Contract, ContractTransaction, Signer } from 'ethers'

function getUrlFileExtension(fileUrl: string): string {
  const splittedFileUrl = fileUrl.split('.')
  return splittedFileUrl[splittedFileUrl.length - 1]
}

async function getAlgorithmContainerPreset(
  dockerImage: string
): Promise<MetadataAlgorithmContainer> {
  if (dockerImage === '') return

  const preset = algorithmContainerPresets.find(
    (preset) => `${preset.image}:${preset.tag}` === dockerImage
  )
  preset.checksum = await (
    await getContainerChecksum(preset.image, preset.tag)
  ).checksum
  return preset
}

function dateToStringNoMS(date: Date): string {
  return date.toISOString().replace(/\.[0-9]{3}Z/, 'Z')
}

function transformTags(originalTags: string[]): string[] {
  const transformedTags = originalTags?.map((tag) => slugify(tag).toLowerCase())
  return transformedTags
}

// Ensure title includes configured prefix (once), using configured separator.
function applyTitlePrefix(title: string): string {
  const prefix = assetTitlePrefix?.trim()
  if (!title || !prefix) return title
  const sep = (assetTitleSeparator || '-').trim()
  const normalizedWithSep = `${prefix} ${sep} `

  if (title.startsWith(normalizedWithSep)) return title

  if (title.startsWith(prefix + ' ')) {
    const rest = title.substring((prefix + ' ').length).trimStart()
    return normalizedWithSep + rest
  }
  if (title.startsWith(prefix + '-')) {
    const rest = title.substring((prefix + '-').length).trimStart()
    return normalizedWithSep + rest
  }
  if (title.startsWith(prefix)) {
    const rest = title.substring(prefix.length).trimStart()
    return rest ? normalizedWithSep + rest : normalizedWithSep.trim()
  }
  return normalizedWithSep + title
}

export function transformConsumerParameters(
  parameters: FormConsumerParameter[]
): ConsumerParameter[] {
  if (!parameters?.length) return

  const transformedValues = parameters.map((param) => {
    const options =
      param.type === 'select'
        ? // Transform from { key: string, value: string } into { key: value }
          JSON.stringify(
            param.options?.map((opt) => ({ [opt.key]: opt.value }))
          )
        : undefined

    const required = param.required === 'required'

    return {
      ...param,
      options,
      required,
      default: param.default.toString()
    }
  })

  return transformedValues as ConsumerParameter[]
}

export function generateCredentials(
  oldCredentials: Credentials,
  updatedAllow: string[],
  updatedDeny: string[]
): Credentials {
  const updatedCredentials = {
    allow: oldCredentials?.allow || [],
    deny: oldCredentials?.deny || []
  }

  const credentialTypes = [
    { type: 'allow', values: updatedAllow },
    { type: 'deny', values: updatedDeny }
  ]

  credentialTypes.forEach((credentialType) => {
    updatedCredentials[credentialType.type] = [
      ...updatedCredentials[credentialType.type].filter(
        (credential) => credential?.type !== 'address'
      ),
      ...(credentialType.values.length > 0
        ? [{ type: 'address', values: credentialType.values }]
        : [])
    ]
  })

  return updatedCredentials
}

export async function transformPublishFormToDdo(
  values: FormPublishData,
  // Those 2 are only passed during actual publishing process
  // so we can always assume if they are not passed, we are on preview.
  datatokenAddress?: string,
  nftAddress?: string,
  signer?: Signer
): Promise<DDO> {
  const { metadata, services, policies, user } = values
  const { chainId, accountId } = user
  const {
    type,
    name,
    description,
    tags,
    author,
    termsAndConditions,
    dockerImage,
    dockerImageCustom,
    dockerImageCustomTag,
    dockerImageCustomEntrypoint,
    dockerImageCustomChecksum,
    usesConsumerParameters,
    consumerParameters,
    gaiaXInformation,
    saas
  } = metadata
  const { access, files, links, providerUrl } = services[0]
  const { timeout, allow, deny } = policies

  const did = nftAddress ? generateDid(nftAddress, chainId) : '0x...'
  const currentTime = dateToStringNoMS(new Date())
  const isPreview = !datatokenAddress && !nftAddress

  const algorithmContainerPresets =
    type === 'algorithm' && dockerImage !== '' && dockerImage !== 'custom'
      ? await getAlgorithmContainerPreset(dockerImage)
      : null

  // Transform from files[0].url to string[] assuming only 1 file
  const filesTransformed = files?.length &&
    files[0].valid && [sanitizeUrl(files[0].url)]
  const linksTransformed = links?.length &&
    links[0].valid && [sanitizeUrl(links[0].url)]

  const saasDetails =
    files[0].type === 'saas'
      ? {
          redirectUrl: sanitizeUrl(files[0].url),
          paymentMode: saas.paymentMode
        }
      : {}

  const consumerParametersTransformed = usesConsumerParameters
    ? transformConsumerParameters(consumerParameters)
    : undefined

  const accessTermsFileInfo = gaiaXInformation.termsAndConditions
  const accessTermsUrlTransformed = accessTermsFileInfo?.length &&
    accessTermsFileInfo[0].valid && [sanitizeUrl(accessTermsFileInfo[0].url)]

  const newMetadata: Metadata = {
    created: currentTime,
    updated: currentTime,
    type,
    name: applyTitlePrefix(name),
    description,
    tags: transformTags(tags),
    author,
    license: values.metadata.license || defaultTermsAndConditionsUrl,
    links: linksTransformed,
    additionalInformation: {
      termsAndConditions,
      gaiaXInformation: {
        termsAndConditions: [
          { url: accessTermsUrlTransformed || defaultTermsAndConditionsUrl }
        ],
        ...(type === 'dataset' && {
          containsPII: gaiaXInformation.containsPII,
          PIIInformation: gaiaXInformation.PIIInformation
        }),
        serviceSD: gaiaXInformation?.serviceSD
      },
      ...(files[0].type === 'saas' && { saas: saasDetails })
    },
    ...(type === 'algorithm' &&
      dockerImage !== '' && {
        algorithm: {
          language: filesTransformed?.length
            ? getUrlFileExtension(filesTransformed[0])
            : '',
          version: '0.1',
          container: {
            entrypoint:
              dockerImage === 'custom'
                ? dockerImageCustomEntrypoint
                : algorithmContainerPresets.entrypoint,
            image:
              dockerImage === 'custom'
                ? dockerImageCustom
                : algorithmContainerPresets.image,
            tag:
              dockerImage === 'custom'
                ? dockerImageCustomTag
                : algorithmContainerPresets.tag,
            checksum:
              dockerImage === 'custom'
                ? dockerImageCustomChecksum
                : algorithmContainerPresets.checksum
          },
          consumerParameters: consumerParametersTransformed
        }
      })
  }

  const file = {
    nftAddress,
    datatokenAddress,
    files: [normalizeFile(files[0].type, files[0], chainId)]
  }

  const filesEncrypted =
    !isPreview &&
    files?.length &&
    (files[0].valid || files[0].type === 'saas') &&
    (await getEncryptedFiles(file, chainId, providerUrl.url, signer))

  const newService: Service = {
    id: getHash(datatokenAddress + filesEncrypted),
    type: access,
    files: filesEncrypted || '',
    datatokenAddress,
    serviceEndpoint: providerUrl.url,
    timeout: mapTimeoutStringToSeconds(timeout),
    ...(access === 'compute' && {
      compute: values.services[0].computeOptions
    }),
    consumerParameters: values.services[0].usesConsumerParameters
      ? transformConsumerParameters(values.services[0].consumerParameters)
      : undefined
  }

  const newCredentials = generateCredentials(undefined, allow, deny)

  const newDdo: DDO = {
    '@context': ['https://w3id.org/did/v1'],
    id: did,
    nftAddress,
    version: '4.1.0',
    chainId,
    metadata: newMetadata,
    services: [newService],
    credentials: newCredentials,
    // Only added for DDO preview, reflecting Asset response,
    // again, we can assume if `datatokenAddress` is not passed,
    // we are on preview.
    ...(!datatokenAddress && {
      datatokens: [
        {
          name: values.services[0].dataTokenOptions.name,
          symbol: values.services[0].dataTokenOptions.symbol
        }
      ],
      nft: {
        ...generateNftCreateData(values?.metadata.nft, accountId)
      }
    })
  }

  return newDdo
}

export async function createTokensAndPricing(
  values: FormPublishData,
  accountId: string,
  config: Config,
  nftFactory: NftFactory
) {
  if (values.user.chainId !== 11155420)
    throw new Error('Switch your wallet to OP Sepolia before publishing.')
  const { type, price } = values.pricing
  if (type !== 'free' && type !== 'fixed')
    throw new Error('Select Free or Priced before publishing.')
  if (type === 'fixed' && !(price >= 1 && price <= 1000000))
    throw new Error(
      `Enter a price from 1 to 1,000,000 ${OCEAN_DISPLAY_SYMBOL}.`
    )
  if (!nftFactory?.signer || !accountId)
    throw new Error('Connect your publishing wallet and try again.')

  const { signer, contract } = nftFactory
  const [walletAddress, walletChainId, balance] = await Promise.all([
    signer.getAddress(),
    signer.getChainId(),
    signer.getBalance()
  ])
  if (walletChainId !== values.user.chainId)
    throw new Error(
      'Switch your publishing wallet to OP Sepolia before retrying.'
    )
  if (walletAddress.toLowerCase() !== accountId.toLowerCase())
    throw new Error(
      'The publishing wallet changed. Reconnect it and try again.'
    )
  if (balance.isZero())
    throw new Error(
      `The publishing wallet (${walletAddress}) needs OP Sepolia ETH for gas.`
    )
  const url = new URL(getMetadataEncryptionNodeUrl(values.user.chainId))
  if (
    url.protocol !== 'https:' ||
    ['localhost', '127.0.0.1'].includes(url.hostname)
  )
    throw new Error(
      'Configure a public HTTPS Ocean Node URL before publishing.'
    )

  const status = await axios.get(url.toString(), { timeout: 15000 })
  if (!status.data.chainIds?.map(String).includes('11155420'))
    throw new Error(
      `${url.hostname} must support OP Sepolia (11155420) before publishing.`
    )
  const baseToken = config?.oceanTokenAddress
  if (type === 'fixed' && (!baseToken || !config.fixedRateExchangeAddress))
    throw new Error('OP Sepolia fixed pricing is not configured.')
  const feeToken =
    process.env.NEXT_PUBLIC_OCEAN_TOKEN_ADDRESS ||
    (type === 'free' ? values.pricing.baseToken?.address : baseToken) ||
    baseToken

  if (!feeToken)
    throw new Error(
      'Pricing token is still loading. Please return to Pricing, wait a moment, and try again.'
    )

  const nftCreateData: NftCreateData = generateNftCreateData(
    values.metadata.nft,
    accountId,
    values.metadata.transferable
  )
  LoggerInstance.log('[publish] Creating NFT with metadata', nftCreateData)
  const options = values.services[0].dataTokenOptions
  const { name, symbol } =
    options.name && options.symbol ? options : generateDtName()
  const feeDecimals =
    feeToken === ZERO_ADDRESS || Number(publisherMarketOrderFee) === 0
      ? 18
      : Number(await getTokenDecimals(signer, feeToken))
  const ercParams = {
    templateIndex: defaultDatatokenTemplateIndex,
    strings: [name, symbol],
    addresses: [accountId, accountId, marketFeeAddress, feeToken],
    uints: [
      parseEther(
        '115792089237316195423570985008687907853269984665640564039457'
      ),
      parseUnits(publisherMarketOrderFee, feeDecimals)
    ],
    bytess: []
  }

  LoggerInstance.log('[publish] Creating datatoken with ercParams', ercParams)

  const dispenserParams: DispenserCreationParams = {
    dispenserAddress: config.dispenserAddress,
    maxTokens: parseEther('1').toString(),
    maxBalance: parseEther('1').toString(),
    withMint: true,
    allowedSwapper: ZERO_ADDRESS
  }

  // Submit through the SDK's ethers contract so wallet/RPC errors reach the UI.
  // The SDK submission wrapper discards these errors and returns null.
  const method =
    type === 'fixed'
      ? 'createNftWithErc20WithFixedRate'
      : 'createNftWithErc20WithDispenser'
  const pricingParams =
    type === 'fixed'
      ? {
          fixedPriceAddress: config.fixedRateExchangeAddress,
          addresses: [baseToken, accountId, marketFeeAddress, ZERO_ADDRESS],
          uints: [
            Number(await getTokenDecimals(signer, baseToken)),
            18,
            parseEther(new Decimal(price).toFixed()),
            parseEther(
              new Decimal(publisherMarketFixedSwapFee).div(100).toFixed()
            ),
            1
          ]
        }
      : dispenserParams
  const args = [nftCreateData, ercParams, pricingParams] as const
  const estimate = await contract.estimateGas[method](...args)
  const tx: ContractTransaction = await contract[method](...args, {
    gasLimit: estimate.add(20000)
  })
  if (!tx?.hash)
    throw new Error(
      'The wallet did not return a transaction hash. Check wallet activity before retrying.'
    )
  return tx
}

export async function getCreatedTokens(
  tx: ContractTransaction,
  factory: Contract
) {
  let trxReceipt: Awaited<ReturnType<ContractTransaction['wait']>>
  try {
    trxReceipt = await tx.wait()
  } catch (error) {
    if (
      error.code !== 'TRANSACTION_REPLACED' ||
      error.cancelled ||
      error.receipt?.status !== 1
    )
      throw error
    trxReceipt = error.receipt
  }
  const getCreatedAddress = (event: string): string | undefined => {
    const topic = factory.interface.getEventTopic(event)
    const log = trxReceipt.logs.find(
      (entry) =>
        entry.address.toLowerCase() === tx.to?.toLowerCase() &&
        entry.topics[0] === topic
    )
    return log && factory.interface.parseLog(log).args.newTokenAddress
  }
  const erc721Address = getCreatedAddress('NFTCreated')
  const datatokenAddress = getCreatedAddress('TokenCreated')
  const txHash = trxReceipt.transactionHash
  if (!erc721Address || !datatokenAddress)
    throw new Error(
      `Transaction ${txHash} did not report the created tokens. Check the receipt before retrying.`
    )
  LoggerInstance.log('[publish] Created NFT and datatoken', txHash)

  return { erc721Address, datatokenAddress, txHash }
}

export function getPublishTransactionError(error: unknown): string {
  const failure = error as {
    code?: string | number
    reason?: string
    message?: string
    error?: { code?: string | number; message?: string }
  }
  const codes = [failure?.code, failure?.error?.code].map(String)
  if (codes.includes('4001') || codes.includes('ACTION_REJECTED'))
    return 'The wallet rejected the transaction. Retry and approve it in your wallet.'
  const message = failure?.error?.message || failure?.reason || failure?.message
  if (
    codes.includes('INSUFFICIENT_FUNDS') ||
    message?.toLowerCase().includes('insufficient funds')
  )
    return 'The publishing wallet does not have enough OP Sepolia ETH for gas.'
  if (codes.includes('-32002'))
    return 'A wallet request is already pending. Open your wallet to review it.'
  return (
    message || 'Token creation failed. Check wallet activity before retrying.'
  )
}

export function getComplianceApiVersion(context?: string[]): string {
  const latest = complianceApiVersion

  if (
    !context ||
    !context.length ||
    context.some(
      (e) =>
        allowedGaiaXRegistryDomains.findIndex((x) => e.startsWith(x)) !== -1
    )
  )
    return latest

  return '2204'
}

export async function signServiceCredential(
  rawServiceCredential: any
): Promise<any> {
  if (!rawServiceCredential) return
  try {
    const response = await axios.post(
      `${complianceUri}/api/sign`,
      rawServiceCredential
    )
    const signedServiceCredential = {
      selfDescriptionCredential: { ...rawServiceCredential },
      ...response.data
    }

    return signedServiceCredential
  } catch (error) {
    LoggerInstance.error(error.message)
  }
}

export async function storeRawServiceSD(signedSD: {
  complianceCredentials: any
  selfDescriptionCredential: any
}): Promise<{
  verified: boolean
  storedSdUrl: string | undefined
}> {
  if (!signedSD) return { verified: false, storedSdUrl: undefined }

  const baseUrl = `${complianceUri}/api/service-offering/verify/raw?store=true`
  try {
    const response = await axios.post(baseUrl, signedSD)
    if (response?.status === 409) {
      return {
        verified: false,
        storedSdUrl: undefined
      }
    }
    if (response?.status === 200) {
      return { verified: true, storedSdUrl: response.data.storedSdUrl }
    }

    return { verified: false, storedSdUrl: undefined }
  } catch (error) {
    LoggerInstance.error(error.message)
    return { verified: false, storedSdUrl: undefined }
  }
}

export async function verifyRawServiceCredential(
  rawServiceCredential: string,
  assetDid?: string
): Promise<{
  verified: boolean
  complianceApiVersion?: string
  idMatch?: boolean
  isIdMatchVerifiable?: string
  responseBody?: any
}> {
  if (!rawServiceCredential) return { verified: false }

  const parsedServiceCredential = JSON.parse(rawServiceCredential)
  // TODO: put back the compliance API version check
  // const complianceApiVersion = getComplianceApiVersion(
  //   parsedServiceSD?.selfDescriptionCredential?.['@context']
  // )

  const baseUrl = `${complianceUri}/v1/api/credential-offers`
  const verifiedAndComplianceApiVersion = {
    verified: true,
    complianceApiVersion
  }

  try {
    const response = await axios.post(baseUrl, parsedServiceCredential)
    if (response?.status === 409) {
      return {
        verified: false,
        responseBody: response.data.body
      }
    }
    if (response?.status === 201) {
      const serviceOfferings =
        parsedServiceCredential.verifiableCredential.filter(
          (credential) =>
            credential?.credentialSubject?.type === 'gx:ServiceOffering'
        )
      if (serviceOfferings.length === 1) {
        const credentialSubject = serviceOfferings[0]?.credentialSubject
        return {
          ...verifiedAndComplianceApiVersion,
          idMatch: assetDid
            ? assetDid?.toLowerCase() === credentialSubject?.id?.toLowerCase()
            : false
        }
      } else {
        const dependsOnIds = serviceOfferings
          .filter((service) => service?.credentialSubject?.['gx:dependsOn'])
          .flatMap((service) => service?.credentialSubject?.['gx:dependsOn'])
          .map((dependsOn) => dependsOn?.id)
        const rootService = serviceOfferings
          .filter(
            (service) => !dependsOnIds.includes(service?.credentialSubject?.id)
          )
          .map((service) => service?.credentialSubject?.id)
        if (rootService.length > 1) {
          return {
            ...verifiedAndComplianceApiVersion,
            idMatch: assetDid
              ? rootService?.includes(assetDid) ||
                rootService?.includes(assetDid?.toLowerCase())
              : false,
            isIdMatchVerifiable: 'Too many root services'
          }
        } else if (rootService.length < 1) {
          return {
            ...verifiedAndComplianceApiVersion,
            idMatch: false,
            isIdMatchVerifiable: 'No root service found'
          }
        } else {
          return {
            ...verifiedAndComplianceApiVersion,
            idMatch: assetDid
              ? rootService?.includes(assetDid) ||
                rootService?.includes(assetDid?.toLowerCase())
              : false
          }
        }
      }
    }

    return { verified: false }
  } catch (error) {
    LoggerInstance.error(error.message)
    return { verified: false }
  }
}

export async function getServiceCredential(url: string): Promise<string> {
  if (!url) return

  try {
    const serviceCredential = await axios.get(url)
    return JSON.stringify(serviceCredential.data, null, 2)
  } catch (error) {
    LoggerInstance.error(error.message)
  }
}

export function getFormattedCodeString(parsedCodeBlock: any): string {
  const formattedString = JSON.stringify(parsedCodeBlock, null, 2)
  return `\`\`\`\n${formattedString}\n\`\`\``
}

export function updateServiceCredential(
  ddo: DDO,
  serviceCredential: ServiceCredential
): DDO {
  const { raw, url } = serviceCredential
  ddo.metadata.additionalInformation.gaiaXInformation.serviceSelfDescription = {
    raw,
    url
  }

  return ddo
}

export function getPublisherFromServiceCredential(
  serviceCredential: any
): string {
  if (!serviceCredential) return
  const parsedServiceCredential =
    typeof serviceCredential === 'string'
      ? JSON.parse(serviceCredential)
      : serviceCredential

  const legalParticipant = parsedServiceCredential.verifiableCredential.find(
    (credential) =>
      credential?.credentialSubject?.type === 'gx:LegalParticipant'
  )

  const legalName = legalParticipant?.credentialSubject?.['gx:legalName']

  const publisher =
    typeof legalName === 'string' ? legalName : legalName?.['@value']

  return publisher
}
