import { ReactElement } from 'react'
import Button from '@components/@shared/atoms/Button'
import styles from './index.module.css'

export default function Faucet(): ReactElement {
  return (
    <div className={styles.card}>
      <p className={styles.description}>
        Select OP Sepolia in the Superchain Faucet and use your wallet address
        to claim test ETH for transaction fees.
      </p>
      <Button href="https://console.optimism.io/faucet" style="primary">
        Open Superchain Faucet
      </Button>
    </div>
  )
}
