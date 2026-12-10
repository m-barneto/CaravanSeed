// field names the setting an error belongs to, such as global_terrain.min_y, regionGrid.margin or constraints:<id>, or is null for none.
export type FieldError = { field: string | null, message: string }

export class InvalidFields extends Error {
	constructor(readonly errors: FieldError[]) {
		super(errors.map(error => error.message).join('\n'))
	}
}
