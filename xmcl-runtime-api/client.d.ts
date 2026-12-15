/*
 * This file is for client used type definition file.
 * The client should add this via @xmcl/runtime-api/client to their types array in tsconfig.
 */
declare const taskMonitor: import('.').TaskMonitor
declare const serviceChannels: import('.').ServiceChannels
declare const rendererTelemetry: import('.').RendererTelemetryChannel
declare const windowController: import('.').WindowController
declare const multiplayer: import('.').Multiplayer
declare const appsHost: import('.').AppsHost
declare const bootstrap: import('.').Bootstrap
declare const pluginHost: import('.').UserPluginHostBridge
