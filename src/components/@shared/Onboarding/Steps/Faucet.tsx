import { ReactElement } from 'react'
import Button from '@components/@shared/atoms/Button'
import content from '../../../../../content/onboarding/steps/faucet.json'
import StepBody from '../StepBody'
import StepHeader from '../StepHeader'

export default function Faucet(): ReactElement {
  return (
    <div>
      <StepHeader title={content.title} subtitle={content.subtitle} />
      <StepBody body={content.body}>
        <Button to="/faucet" style="primary">
          Get OP Sepolia ETH
        </Button>
      </StepBody>
    </div>
  )
}
