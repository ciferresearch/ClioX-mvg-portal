import { ReactElement } from 'react'
import Status from '@shared/atoms/Status'
import Badge from '@shared/atoms/Badge'
import Tooltip from '@shared/atoms/Tooltip'
import NetworkName from '@shared/NetworkName'
import styles from './Network.module.css'
import { useNetwork } from 'wagmi'
import useNetworkMetadata from '@hooks/useNetworkMetadata'
import { useUserPreferences } from '@context/UserPreferences'
import Caret from '@images/caret.svg'

export default function Network(): ReactElement {
  const { chain, chains } = useNetwork()
  const { isTestnet, isSupportedOceanNetwork } = useNetworkMetadata()
  const { chainIds } = useUserPreferences()
  const supportedNetworks = chains
    .filter(({ id }) => chainIds.includes(id))
    .map(({ name }) => name)
    .join(' or ')
  const networkHint = supportedNetworks
    ? `Switch your wallet to ${supportedNetworks} to use this page.`
    : 'Your wallet network is unavailable on this page.'

  return chain?.id ? (
    <button className={styles.network}>
      {!isSupportedOceanNetwork && (
        <Tooltip content={networkHint}>
          <Status state="error" className={styles.warning} />
        </Tooltip>
      )}
      <NetworkName className={styles.name} networkId={chain.id} minimal />
      {isTestnet && <Badge label="Test" className={styles.badge} />}
      <Caret aria-hidden="true" className={styles.caret} />
    </button>
  ) : null
}
