import assert from "node:assert/strict"
import { readFile, readdir, mkdir, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import process from "node:process"
import { test } from "node:test"
import { URL } from "node:url"
import { build } from "vite"

const readSource = (name) => readFile(new URL(`../src/${name}`, import.meta.url), "utf8")

async function buildWithMode(mode, outDir) {
  process.env.VITE_APP_MODE = mode
  // Prove that a deployment misconfiguration cannot re-enable demo login in an API build.
  process.env.VITE_SHOW_DEMO_LOGIN = "true"
  const moduleIds = []
  await build({
    mode: "production",
    logLevel: "error",
    plugins: [{
      name: "capture-bundle-module-graph",
      generateBundle() {
        moduleIds.push(...this.getModuleIds())
      },
    }],
    build: { outDir, sourcemap: true },
  })
  return moduleIds
}

async function readArtifacts(directory) {
  const files = await readdir(directory, { recursive: true, withFileTypes: true })
  return Promise.all(files.filter((file) => file.isFile()).map(async (file) => {
    const absolutePath = path.join(file.parentPath, file.name)
    return [path.relative(directory, absolutePath), await readFile(absolutePath)]
  }))
}

function includesModule(modules, suffix) {
  return modules.some((module) => module.split(path.sep).join("/").endsWith(suffix))
}

test("API output excludes demo authentication modules and values, while explicit demo output includes them", async () => {
  const buildDir = await mkdtemp(path.join(tmpdir(), "ceh-frontend-bundle-"))
  try {
    const loginSource = await readSource("screens/demoAccounts.ts")
    const mockSource = await readSource("api/mockAdapter.ts")
    const sensitiveValues = [
      ...[...loginSource.matchAll(/const DEMO_PASSWORD\s*=\s*["']([^"']+)["']/g)].map(([, value]) => value),
      ...[...mockSource.matchAll(/token:\s*["']([^"']+)["']/g)].map(([, value]) => value),
    ]
    assert.ok(sensitiveValues.length > 0, "fixture values were found in demo sources")
    const apiDir = path.join(buildDir, "api")
    const demoDir = path.join(buildDir, "demo")
    await mkdir(apiDir)
    await mkdir(demoDir)
    const apiBuild = await buildWithMode("api", apiDir)
    const apiArtifacts = await readArtifacts(apiDir)
    assert.ok(apiArtifacts.some(([name]) => name.endsWith(".js.map")), "test must check source maps")
    const unexpectedArtifacts = apiArtifacts.filter(([, bytes]) => sensitiveValues.some((value) => bytes.includes(value)))
    assert.deepEqual(unexpectedArtifacts.map(([name]) => name), [], "unexpected credential fixture in API artifacts")
    assert.equal(includesModule(apiBuild, "/api/mockAdapter.ts"), false)
    assert.equal(includesModule(apiBuild, "/screens/demoAccounts.ts"), false)

    const demoBuild = await buildWithMode("demo", demoDir)
    assert.equal(includesModule(demoBuild, "/api/mockAdapter.ts"), true)
    assert.equal(includesModule(demoBuild, "/screens/demoAccounts.ts"), true)
    const demoArtifacts = await readArtifacts(demoDir)
    assert.ok(sensitiveValues.every((value) => demoArtifacts.some(([, bytes]) => bytes.includes(value))),
      "explicit demo output must retain its fixtures")
  } finally {
    await rm(buildDir, { recursive: true, force: true })
  }
})
