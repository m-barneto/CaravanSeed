import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { TilePool } from './tilePool.js'
import type { TileJob } from './tilePool.js'
import { formatViewState, parseViewState } from './viewState.js'

const CLOSEST_ZOOM = -2
const FARTHEST_ZOOM = -8
const TILE_SIZE = 256

const mapElement = document.getElementById('map')!
try {
	showMap()
} catch (error) {
	mapElement.className = 'error'
	mapElement.textContent = String(error)
	throw error
}

function showMap() {
	const view = parseViewState(location.search)
	const seed = view.seed.toString()
	const pool = new TilePool(Math.max(1, Math.min(8, navigator.hardwareConcurrency - 1)))
	const jobs = new WeakMap<HTMLElement, TileJob>()

	class BiomeLayer extends L.GridLayer {
		createTile(coords: L.Coords, done: L.DoneCallback) {
			const canvas = document.createElement('canvas')
			canvas.width = canvas.height = TILE_SIZE
			const blocksPerPixel = 2 ** -coords.z
			const job = pool.render({ seed, originX: coords.x * TILE_SIZE * blocksPerPixel, originZ: coords.y * TILE_SIZE * blocksPerPixel, blocksPerPixel, size: TILE_SIZE })
			jobs.set(canvas, job)
			job.promise.then(
				pixels => {
					canvas.getContext('2d')!.putImageData(new ImageData(pixels, TILE_SIZE, TILE_SIZE), 0, 0)
					done(undefined, canvas)
				},
				error => done(error, canvas),
			)
			return canvas
		}
	}

	const map = L.map(mapElement, { crs: L.CRS.Simple, minZoom: FARTHEST_ZOOM, maxZoom: CLOSEST_ZOOM })
	new BiomeLayer({ tileSize: TILE_SIZE, minZoom: FARTHEST_ZOOM, maxZoom: CLOSEST_ZOOM })
		.on('tileunload', (event: L.TileEvent) => jobs.get(event.tile)?.cancel())
		.addTo(map)
	map.setView(toLatLng(view.x, view.z), Math.min(CLOSEST_ZOOM, Math.max(FARTHEST_ZOOM, view.zoom)))
	map.on('moveend', () => {
		const centre = map.getCenter()
		const search = formatViewState({ seed: view.seed, x: Math.round(centre.lng), z: Math.round(-centre.lat), zoom: map.getZoom() })
		history.replaceState(null, '', `?${search}`)
	})
}

function toLatLng(x: number, z: number) {
	return L.latLng(-z, x)
}
