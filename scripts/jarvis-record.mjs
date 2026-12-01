/**
 * Refresh the client build record after an additive bundle rebuild.
 * Run with: node --import tsx/esm scripts/jarvis-record.mjs
 */
import { resolve } from 'node:path'
import {
  CLIENT_BUILD_PROFILE_SELECTOR,
  clientBuildProcessEnvironment,
  repositoryClientBuildEnvironment,
  resolveClientBuildEnvironment,
  writeClientBuildRecord,
} from './client-build-environment.ts'

const root = resolve(import.meta.dirname, '..')
const repository = repositoryClientBuildEnvironment(root, process.env)
const profile = process.env[CLIENT_BUILD_PROFILE_SELECTOR]
const environment = resolveClientBuildEnvironment(repository, profile)
const record = writeClientBuildRecord(root, clientBuildProcessEnvironment(process.env, environment))
console.log(`[jarvis] build record refreshed (${String(record.artifacts.fileCount)} artifacts)`)
