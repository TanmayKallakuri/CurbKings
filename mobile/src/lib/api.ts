import { decode } from 'base64-arraybuffer'
import * as Crypto from 'expo-crypto'
import { File } from 'expo-file-system'
import { Platform } from 'react-native'
import {
  FUNCTIONS,
  RPC,
  STORAGE_BUCKET,
  photoPathFor,
  type CreatePostRequest,
  type CreatePostResponse,
  type MyDevice,
  type NearbyPost,
  type NotHereResult,
  type NudgeResult,
  type RegisterDeviceRequest,
  type RegisterDeviceResponse,
  type ReportResult,
  type RpcArgs,
} from '@/contracts'
import { toApiError } from './apiError'
import { supabase } from './supabase'

function fail(error: { message: string }): never {
  throw new Error(error.message)
}

async function invoke<Res>(name: string, body: Record<string, unknown>): Promise<Res> {
  const { data, error } = await supabase.functions.invoke<Res>(name, { body })
  if (error) throw await toApiError(error)
  return data as Res
}

async function rpc<Name extends keyof RpcArgs, Res>(
  name: Name,
  args: RpcArgs[Name],
): Promise<Res> {
  const { data, error } = await supabase.rpc(name, args)
  if (error) fail(error)
  return data as Res
}

export async function ensureSession(): Promise<string> {
  const { data: current } = await supabase.auth.getSession()
  if (current.session) return current.session.user.id
  const { data, error } = await supabase.auth.signInAnonymously()
  if (error) fail(error)
  if (!data.user) throw new Error('Anonymous sign-in returned no user')
  return data.user.id
}

export function registerDevice(req: RegisterDeviceRequest): Promise<RegisterDeviceResponse> {
  return invoke(FUNCTIONS.registerDevice, req)
}

export function createPost(req: CreatePostRequest): Promise<CreatePostResponse> {
  return invoke(FUNCTIONS.createPost, req)
}

export async function myDevice(): Promise<MyDevice> {
  const rows = await rpc<typeof RPC.myDevice, MyDevice[]>(RPC.myDevice, {})
  if (!rows[0]) throw new Error('device_not_registered')
  return rows[0]
}

export function updateMySettings(args: RpcArgs['update_my_settings']): Promise<void> {
  return rpc(RPC.updateMySettings, args)
}

export function updateMyLocation(args: RpcArgs['update_my_location']): Promise<void> {
  return rpc(RPC.updateMyLocation, args)
}

export function nearbyPosts(args: RpcArgs['nearby_posts']): Promise<NearbyPost[]> {
  return rpc(RPC.nearbyPosts, args)
}

export function respondNudge(args: RpcArgs['respond_nudge']): Promise<NudgeResult> {
  return rpc(RPC.respondNudge, args)
}

export function markNotHere(args: RpcArgs['mark_not_here']): Promise<NotHereResult> {
  return rpc(RPC.markNotHere, args)
}

export function reportPost(args: RpcArgs['report_post']): Promise<ReportResult> {
  return rpc(RPC.reportPost, args)
}

export function deleteMyData(): Promise<void> {
  return rpc(RPC.deleteMyData, {})
}

async function readPhoto(localUri: string): Promise<ArrayBuffer> {
  if (Platform.OS === 'web') return await (await fetch(localUri)).arrayBuffer()
  return decode(await new File(localUri).base64())
}

export async function uploadPhoto(localUri: string, authUserId: string): Promise<string> {
  const photo = await readPhoto(localUri)
  const path = photoPathFor(authUserId, Crypto.randomUUID())
  const { error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(path, photo, { contentType: 'image/jpeg' })
  if (error) fail(error)
  return path
}

export async function photoUrls(paths: string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {}
  const { data, error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .createSignedUrls(paths, 3600)
  if (error) fail(error)
  const urls: Record<string, string> = {}
  for (const item of data) {
    if (item.path && item.signedUrl) urls[item.path] = item.signedUrl
  }
  return urls
}
