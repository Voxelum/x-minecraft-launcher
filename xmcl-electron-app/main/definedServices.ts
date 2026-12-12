import { AgentControlService } from '@xmcl/runtime/agentControl/AgentControlService'
import { BaseService } from '@xmcl/runtime/app'
import { AgentService } from '@xmcl/runtime/agent'
import { AuthlibInjectorService } from '@xmcl/runtime/authlibInjector'
import { BedrockService } from '@xmcl/runtime/bedrock'
import { CollectionService } from '@xmcl/runtime/collection'
import { DedicatedRentalService } from '@xmcl/runtime/dedicatedRental'
import { XmclAccountService } from '@xmcl/runtime/xmclAccount'
import { ExternalCredentialService } from '@xmcl/runtime/credential/ExternalCredentialService'
import { ElyByService } from '@xmcl/runtime/elyby'
import { VersionInstallService, VersionMetadataService } from '@xmcl/runtime/install'
import {
  InstanceLogService,
  InstanceModsService,
  InstanceOptionsService,
  InstanceSavesService,
  InstanceResourcePackService,
  InstanceScreenshotService,
  InstanceServerInfoService,
  InstanceService,
  InstanceShaderPacksService,
  InstanceThemeService,
  InstanceModsGroupService,
  InstanceBlueprintsService,
} from '@xmcl/runtime/instance'
import {
  InstanceIOService,
  InstanceInstallService,
  InstanceManifestService,
  SharedProfileService,
} from '@xmcl/runtime/instanceIO'
import { JavaService } from '@xmcl/runtime/java'
import { LaunchService, VersionService } from '@xmcl/runtime/launch'
import { ProjectMappingService } from '@xmcl/runtime/moddb'
import { ModMetadataService } from '@xmcl/runtime/moddb/ModMetadataService'
import { BlueprintMarketService } from '@xmcl/runtime/market'
import { ModpackService } from '@xmcl/runtime/modpack'
import { PeerService } from '@xmcl/runtime/peer'
import { RemoteServerService } from '@xmcl/runtime/remoteServer'
import { PresenceService } from '@xmcl/runtime/presence'
import { ResourcePackPreviewService } from '@xmcl/runtime/resourcePack'
import { ServerStatusService } from '@xmcl/runtime/serverStatus'
import { ThemeService } from '@xmcl/runtime/theme'
import { BackupService } from '@xmcl/runtime/backup'
import { LocalSkinService, OfficialUserService, UserService, MinecraftFriendsService } from '@xmcl/runtime/user'
import { ServerService } from './ServerService'

export const definedServices = [
  // Main-process-only: it deliberately has no service key, so token access
  // cannot be invoked through renderer service IPC.
  ExternalCredentialService,
  AgentService,
  AgentControlService,
  VersionMetadataService,
  BaseService,
  AuthlibInjectorService,
  CollectionService,
  DedicatedRentalService,
  XmclAccountService,
  BedrockService,
  VersionInstallService,
  ProjectMappingService,
  InstanceIOService,
  InstanceLogService,
  ElyByService,
  InstanceModsService,
  InstanceModsGroupService,
  InstanceOptionsService,
  InstanceResourcePackService,
  InstanceSavesService,
  InstanceService,
  InstanceScreenshotService,
  InstanceShaderPacksService,
  InstanceBlueprintsService,
  BlueprintMarketService,
  PresenceService,
  JavaService,
  LaunchService,
  ModpackService,
  InstanceServerInfoService,
  RemoteServerService,
  ServerService,
  ResourcePackPreviewService,
  InstanceManifestService,
  SharedProfileService,
  ServerStatusService,
  OfficialUserService,
  MinecraftFriendsService,
  UserService,
  LocalSkinService,
  VersionService,
  InstanceInstallService,
  ModMetadataService,
  PeerService,
  ThemeService,
  InstanceThemeService,
  BackupService,
]
