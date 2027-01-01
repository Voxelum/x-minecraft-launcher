import { AsyncLocalStorage } from 'async_hooks'
import type { Client } from '../app/Client'

/** Transport-owned renderer identity, never an argument supplied by the renderer. */
export const serviceCaller = new AsyncLocalStorage<Client>()
