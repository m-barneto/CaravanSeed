import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { defineConfig } from 'vite'

const BUILT_IN_ENTRY = /^data\/[a-z0-9_.-]+\/caravanseed\/(constraint|score)\/(?:[a-z0-9_.-]+\/)*[a-z0-9_.-]+\.json$/

// Dev server only: POST /__save-built-ins with { files: [{ path, text }], deleted: [path] } writes and deletes files under src/main/resources.
function saveBuiltIns(): Plugin {
	const resources = fileURLToPath(new URL('../src/main/resources/', import.meta.url))
	return {
		name: 'save-built-ins',
		apply: 'serve',
		// The page already shows what it saved: refresh the modules for the next load without reloading this one.
		// Last, after import.meta.glob adds its importer for a created or deleted file.
		hotUpdate: {
			order: 'post',
			handler({ file, modules }) {
				if (!file.startsWith(resources.replaceAll('\\', '/'))) return
				for (const mod of modules) this.environment.moduleGraph.invalidateModule(mod)
				return []
			},
		},
		configureServer(server) {
			server.middlewares.use('/__save-built-ins', (req, res) => {
				let body = ''
				req.on('data', chunk => { body += chunk })
				req.on('end', () => {
					try {
						const { files, deleted }: { files: { path: string, text: string }[], deleted: string[] } = JSON.parse(body)
						const invalid = [...files.map(f => f.path), ...deleted].find(path => !BUILT_IN_ENTRY.test(path) || path.split('/').includes('..'))
						if (req.method !== 'POST' || invalid !== undefined) {
							res.statusCode = 400
							res.end(invalid !== undefined ? `Not a built-in Constraint or Score: ${invalid}` : 'Expected POST')
							return
						}
						for (const { path, text } of files) {
							mkdirSync(dirname(resources + path), { recursive: true })
							writeFileSync(resources + path, text)
						}
						for (const path of deleted) {
							rmSync(resources + path)
						}
						res.statusCode = 204
						res.end()
					} catch (error) {
						res.statusCode = 500
						res.end((error as Error).message)
					}
				})
			})
		},
	}
}

export default defineConfig({
	plugins: [saveBuiltIns()],
	server: { fs: { allow: ['..'] } },
	worker: { format: 'es' },
})
