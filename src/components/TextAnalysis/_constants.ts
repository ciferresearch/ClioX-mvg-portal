import type { UseCaseConfig } from '../@shared/VizHub/types'
import { OP_SEPOLIA } from '@utils/nodeCompute'

/**
 * Mapping of { chainId: useCaseAlgorithmDID }
 */
export const TEXT_ANALYSIS_ALGO_DIDS: Record<number, string[]> = {
  [OP_SEPOLIA]: [
    'did:op:cbc28a62a872e0c6a259befec693068733ca46dec5f2f6503403640e3e032811',
    'did:op:1790f86fa4fef56cd81238839b832b3e5827ae2e96fee9cc3bd18d1af802d18f'
  ]
}

export const TEXT_ANALYSIS_DATASET_DIDS: Record<number, string[]> = {
  [OP_SEPOLIA]: [
    'did:op:3cbc47bc5c9e1e36a2b17ac438127b97c432d7e428fc9f4d54daba875db24c8a'
  ]
}

export const TEXT_ANALYSIS_USECASE_NAME = 'textAnalysises'

export const TEXT_ANALYSIS_RESULT_ZIP = {
  fileName: 'result.zip',
  metadataFileName: 'metadata.json',
  detectionsFileName: 'detections.json',
  imagesFolderName: 'images'
}

/**
 * Configuration for Text Analysis use case
 */
export const TEXT_ANALYSIS_CONFIG: UseCaseConfig = {
  useCaseName: TEXT_ANALYSIS_USECASE_NAME,
  algoDids: TEXT_ANALYSIS_ALGO_DIDS,
  resultZip: TEXT_ANALYSIS_RESULT_ZIP
}

/**
 * VizHub configuration for Text Analysis - demonstrating new flexibility
 */
export const TEXT_ANALYSIS_VIZHUB_CONFIG = {
  // Component visibility
  components: {
    wordCloud: true,
    sentiment: true,
    histogram: true,
    timeline: true,
    documentSummary: true,
    futureFeatures: false
  },

  // Customization for distribution charts
  customization: {
    timeline: {
      title: 'Email Count Over Time',
      xAxisLabel: 'Date',
      yAxisLabel: 'Count'
    },
    histogram: {
      title: 'Email Analysis Distribution',
      xAxisLabel: 'Emails per Day',
      yAxisLabel: 'Frequency',
      unit: 'email analysis results'
    }
  }
}
