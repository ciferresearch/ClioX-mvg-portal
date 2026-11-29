import { fireEvent, render, screen } from '@testing-library/react'
import { Formik } from 'formik'
import { useNetwork } from 'wagmi'
import Pricing from '.'
import { initialValues } from '../_constants'

jest.mock('wagmi', () => ({
  ...jest.requireActual('wagmi'),
  useNetwork: jest.fn()
}))

jest.mock('@context/MarketMetadata', () => ({
  useMarketMetadata: () => ({
    appConfig: {
      allowFixedPricing: 'true',
      allowFreePricing: 'true',
      defaultTokenSymbol: 'OCEAN',
      chainIdsSupported: [11155420]
    },
    approvedBaseTokens: []
  })
}))

function PricingForm() {
  return (
    <Formik initialValues={initialValues} onSubmit={jest.fn()}>
      <Pricing />
    </Formik>
  )
}

test('shows Priced with a credit prefix before the wallet network loads', async () => {
  const network = jest.mocked(useNetwork)
  network.mockReturnValue({ chain: undefined, chains: [] })
  const { rerender } = render(<PricingForm />)

  expect(screen.getByRole('tab', { name: 'Free' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('tab', { name: 'Priced' }))
  expect(await screen.findByText('credit')).toBeInTheDocument()

  network.mockReturnValue({
    chain: { id: 32456 } as ReturnType<typeof useNetwork>['chain'],
    chains: []
  })
  rerender(<PricingForm />)
  expect(
    screen.getByRole('tab', { name: 'Priced', selected: true })
  ).toBeInTheDocument()
  expect(screen.getByText('credit')).toBeInTheDocument()
})
