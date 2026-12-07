// 測試用 gRPC 健康檢查伺服器：service 名稱決定回應（""／"api"→SERVING、"down"→NOT_SERVING、其他→NOT_FOUND）
import * as grpc from '@grpc/grpc-js'
import {decodeHealthResponse} from '../../server/services/monitor/checkers/grpc-health-checker'

// 回傳物件：grpc-js 伺服器把假值（空字串）當成「沒收到請求」
function decodeRequest(buffer: Buffer): {service: string} { return {service: buffer.length > 2 ? buffer.subarray(2).toString('utf8') : ''} }
function encodeResponse(status: number): Buffer { return Buffer.from([0x08, status]) }

export async function startGrpcHealthServer(options: {implementHealth?: boolean; delayMs?: number} = {}): Promise<{server: grpc.Server; port: number}> {
  const server = new grpc.Server()
  if (options.implementHealth !== false) {
    server.addService({
      Check: {path: '/grpc.health.v1.Health/Check', requestStream: false, responseStream: false,
        requestSerialize: (value: any) => value, requestDeserialize: decodeRequest,
        responseSerialize: encodeResponse, responseDeserialize: decodeHealthResponse},
    } as any, {
      Check: (call: any, callback: any) => setTimeout(() => {
        const service = call.request.service
        if (service === '' || service === 'api') callback(null, 1)
        else if (service === 'down') callback(null, 2)
        else callback({code: grpc.status.NOT_FOUND, details: 'unknown service'})
      }, options.delayMs ?? 0),
    })
  }
  const port = await new Promise<number>((resolve, reject) => server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (error, bound) => error ? reject(error) : resolve(bound)))
  return {server, port}
}
