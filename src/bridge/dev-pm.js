import { loadProjectConfig } from "../config.js";
import { bridgeOptions, discoverModules, managerScripts } from "./modules.js";

const project = await loadProjectConfig();
const modules = discoverModules(bridgeOptions(project));

export default { scripts: managerScripts(modules) };
