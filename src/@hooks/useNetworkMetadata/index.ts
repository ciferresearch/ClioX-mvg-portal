import { UseNetworkMetadata } from './types'
import networkdata from '../../../content/networks-metadata.json'
import { useEffect, useState } from 'react'
import {
  getNetworkDataById,
  getNetworkDisplayName,
  getNetworkType,
  NetworkType
} from './utils'
import { useMarketMetadata } from '@context/MarketMetadata'
import { useNetwork } from 'wagmi'
import { useRouter } from 'next/router'
import { useCaseChainIds } from '../../../chains.config'

export default function useNetworkMetadata(): UseNetworkMetadata {
  const { appConfig } = useMarketMetadata()
  const { chain } = useNetwork()
  const isUseCase = useRouter()?.pathname?.startsWith('/usecases/')
  const supportedChainIds = isUseCase
    ? useCaseChainIds
    : appConfig.chainIdsSupported

  const [networkDisplayName, setNetworkDisplayName] = useState<string>()
  const [networkData, setNetworkData] = useState<EthereumListsChain>()
  const [isTestnet, setIsTestnet] = useState<boolean>()
  const [isSupportedOceanNetwork, setIsSupportedOceanNetwork] = useState(true)

  const networksList: EthereumListsChain[] = networkdata

  // -----------------------------------
  // Get and set network metadata
  // -----------------------------------
  useEffect(() => {
    if (!chain?.id) return

    const networkData = getNetworkDataById(networksList, chain.id)
    setNetworkData(networkData)

    // Construct network display name
    const networkDisplayName = getNetworkDisplayName(networkData)
    setNetworkDisplayName(networkDisplayName)

    // Check if network is supported by Ocean Protocol
    if (supportedChainIds.includes(chain.id)) {
      setIsSupportedOceanNetwork(true)
    } else {
      setIsSupportedOceanNetwork(false)
    }

    // Check if network is testnet
    setIsTestnet(getNetworkType(networkData) !== NetworkType.Mainnet)
  }, [chain?.id, networksList, supportedChainIds])

  return {
    networksList,
    networkDisplayName,
    networkData,
    isTestnet,
    isSupportedOceanNetwork
  }
}

export * from './utils'
