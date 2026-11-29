import { ReactElement } from 'react'
import { useAccount, useNetwork } from 'wagmi'
import styles from './Details.module.css'
import AddTokenList from './AddTokenList'
import { useUserPreferences } from '@context/UserPreferences'
import AddNetwork from '@components/@shared/AddNetwork'

export default function Details(): ReactElement {
  const { connector: activeConnector } = useAccount()

  const { chains, chain: activeChain } = useNetwork()
  const { chainIds } = useUserPreferences()

  const networksListToDisplay = chains.filter(
    (chain) => chain.id !== activeChain?.id && chainIds.includes(chain.id)
  )

  return (
    <div className={styles.details}>
      <ul>
        <li className={styles.networks}>
          <div title="Networks">Networks</div>
          {networksListToDisplay?.length > 0 &&
            networksListToDisplay.map((chain) => (
              <AddNetwork
                key={`add-network-button-${chain.id}`}
                chainId={chain.id}
                networkName={chain.name}
                disabled={false}
              />
            ))}
        </li>
        {activeConnector?.name === 'MetaMask' && (
          <li className={styles.tokens}>
            <div title="Tokens">Tokens</div>
            <AddTokenList />
          </li>
        )}
      </ul>
    </div>
  )
}
