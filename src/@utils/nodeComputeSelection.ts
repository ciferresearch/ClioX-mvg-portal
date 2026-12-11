import type { Asset } from '@oceanprotocol/lib'
import { getServiceByName } from './ddo'
import {
  getNodeRequestedResources,
  isPaidNodeRoom,
  NodeEnvironment,
  OP_SEPOLIA
} from './nodeCompute'

export function trustsNodeAlgorithm(dataset: Asset, algorithm: Asset) {
  const permissions = getServiceByName(dataset, 'compute')?.compute
  return (
    permissions?.publisherTrustedAlgorithms?.some(
      ({ did, filesChecksum, containerSectionChecksum }) =>
        did === algorithm.id ||
        (did === '*' &&
          filesChecksum === '*' &&
          containerSectionChecksum === '*')
    ) ||
    permissions?.publisherTrustedAlgorithmPublishers?.some(
      (address) => address.toLowerCase() === algorithm.nft?.owner?.toLowerCase()
    )
  )
}

export function nodeRoomCards(room: NodeEnvironment) {
  return (['free', 'paid'] as const)
    .filter((mode) =>
      mode === 'free' ? room.free?.maxJobs > 0 : isPaidNodeRoom(room)
    )
    .map((mode) => {
      const limits = mode === 'free' ? room.free : room
      const resources = getNodeRequestedResources(room, mode)
      const amount = (id: string) =>
        resources.find((r) => r.id === id)?.amount || 0
      const fee = room.fees?.[OP_SEPOLIA]?.[0]
      const priceMin =
        mode === 'free'
          ? 0
          : room.priceMin ??
            fee?.prices?.reduce((sum, r) => sum + amount(r.id) * r.price, 0)
      return {
        id: room.id + '::' + mode,
        roomId: room.id,
        mode,
        desc: room.description,
        maxJobDuration: limits.maxJobDuration,
        maxJobs: limits.maxJobs,
        duration: Math.max(
          limits.minJobDuration,
          Math.min(300, limits.maxJobDuration)
        ),
        feeToken: fee?.feeToken || '',
        priceMin,
        cpuNumber: amount('cpu'),
        ramGB: amount('ram'),
        diskGB: amount('disk'),
        gpuNumber: resources
          .filter(
            (r) =>
              /^gpu/i.test(r.id) ||
              limits.resources
                ?.find((item) => item.id === r.id)
                ?.type?.toLowerCase() === 'gpu'
          )
          .reduce((sum, r) => sum + r.amount, 0),
        currentJobs: room.currentJobs,
        consumerAddress: room.consumerAddress,
        cpuType: '',
        gpuType: '',
        storageExpiry: undefined,
        lastSeen: undefined
      }
    })
}

export type NodeRoomCard = ReturnType<typeof nodeRoomCards>[number]
