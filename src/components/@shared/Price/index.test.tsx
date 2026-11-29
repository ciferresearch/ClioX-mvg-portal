import { render, screen } from '@testing-library/react'
import Price from './index'

describe('@shared/Price', () => {
  it('renders fixed price', () => {
    render(
      <Price
        price={{ value: 10, tokenSymbol: 'OCEAN', tokenAddress: '0x123' }}
      />
    )
    expect(screen.getByText('10')).toBeInTheDocument()
    expect(screen.getByText('credit')).toBeInTheDocument()
  })
  it('preserves the displayed compute fee token', () => {
    render(<Price price={{ value: 5, tokenSymbol: 'devEURAU' }} />)
    expect(screen.getByText('devEURAU')).toBeInTheDocument()
  })
  it('renders free price', () => {
    render(<Price price={{ value: 0 }} />)
    expect(screen.getByText('Free')).toBeInTheDocument()
  })
  it('renders null price', () => {
    render(<Price price={{ value: null }} />)
    expect(screen.getByText('-')).toBeInTheDocument()
  })
})
