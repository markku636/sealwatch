import { test } from 'node:test'
import assert from 'node:assert/strict'
import { user, request, data, cleanup, prisma, type Identity } from './helpers/http'
import { getCurrentNodeId } from '../server/utils/cluster-config'

test('node deletion refuses the current node but allows other nodes', async () => {
  let owner: Identity | undefined
  let currentId: number | undefined
  let otherId: number | undefined
  try {
    owner = await user('nodes')
    // /api/v1/nodes/* 由 auth middleware 要求 platform admin（見 server/middleware/auth.ts）。
    await prisma.user.update({ where: { id: owner.id }, data: { platformAdmin: true } })
    const currentNodeId = getCurrentNodeId()
    const current = await prisma.node.upsert({
      where: { nodeId: currentNodeId },
      create: { nodeId: currentNodeId, nodeName: 'current' },
      update: {},
    })
    currentId = current.id
    const other = await prisma.node.create({
      data: { nodeId: `other-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, nodeName: 'other' },
    })
    otherId = other.id

    const blocked = await request(`/api/v1/nodes/${current.id}`, 'DELETE', owner)
    assert.equal(blocked.status, 400)
    assert.match(await blocked.text(), /Cannot delete the current node/)
    assert.ok(await prisma.node.findUnique({ where: { id: current.id } }))

    await data(await request(`/api/v1/nodes/${other.id}`, 'DELETE', owner))
    assert.equal(await prisma.node.findUnique({ where: { id: other.id } }), null)
  } finally {
    if (currentId !== undefined) await prisma.node.deleteMany({ where: { id: currentId } })
    if (otherId !== undefined) await prisma.node.deleteMany({ where: { id: otherId } })
    if (owner) await cleanup([owner], [])
  }
})
