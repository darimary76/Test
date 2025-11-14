const mineflayer = require('mineflayer')
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder')
const { GoalFollow, GoalBlock } = goals

// CONFIGURA TU SERVIDOR Y VERSIÓN
const bot = mineflayer.createBot({
  host: 'localhost',      // IP o dominio de tu server
  port: 25565,            // Puerto del server
  username: 'MineroBot',  // Nombre del bot (offline) o correo (online)
  version: '1.21.4'       // Fuerza versión (o quita este campo para auto)
})

// Nombre del jugador al que seguirá el bot
const MASTER_NAME = 'darimary136' // <-- pon tu nick EXACTO

let followMaster = false
let stayStill = false

bot.loadPlugin(pathfinder)

bot.once('spawn', () => {
  const mcData = require('minecraft-data')(bot.version)
  const defaultMovements = new Movements(bot, mcData)
  bot.pathfinder.setMovements(defaultMovements)

  bot.chat('Hola! Estoy listo. Comandos: !follow, !stay, !mine <bloque>')
})

// === UTILIDAD: BUSCAR JUGADOR MASTER ===
function getMaster () {
  const player = bot.players[MASTER_NAME]
  if (!player || !player.entity) return null
  return player.entity
}

// === UTILIDAD: ELEGIR LA MEJOR HERRAMIENTA ===
function equipBestToolForBlock (block, callback) {
  // Si el bloque no tiene info de herramientas, no hacemos nada especial
  if (!block || !block.diggable) {
    if (callback) callback()
    return
  }

  const mcData = require('minecraft-data')(bot.version)

  // Lista de herramientas recomendadas para este bloque
  const toolsByMaterial = block.material ? mcData.materials[block.material] : null
  // Si no hay material o herramientas definidas, probamos heurística simple

  let bestItem = null

  // Recorremos inventario y buscamos pico/pala/hacha adecuada
  for (const item of bot.inventory.items()) {
    const name = item.name

    // Heurística:
    // - si es piedra/mineral -> pico
    // - si es tierra/arena/grava -> pala
    // - si es madera -> hacha
    // - si el bloque tiene 'harvestTools' probamos por ahí
    let isCandidate = false

    if (block.harvestTools && block.harvestTools[item.type]) {
      isCandidate = true
    } else if (block.name.includes('log') || block.name.includes('planks') || block.name.includes('wood')) {
      if (name.includes('axe')) isCandidate = true
    } else if (
      block.name.includes('dirt') ||
      block.name.includes('sand') ||
      block.name.includes('gravel') ||
      block.name.includes('clay')
    ) {
      if (name.includes('shovel')) isCandidate = true
    } else if (
      block.name.includes('stone') ||
      block.name.includes('ore') ||
      block.name.includes('deepslate') ||
      block.name.includes('cobblestone')
    ) {
      if (name.includes('pickaxe')) isCandidate = true
    }

    if (isCandidate) {
      // Aquí podrías hacer lógica más avanzada (hierro > piedra > madera, etc.)
      // Por simplicidad, elegimos la primera herramienta válida
      bestItem = item
      break
    }
  }

  if (!bestItem) {
    bot.chat(`No tengo herramienta adecuada para ${block.name}, mino con la mano.`)
    if (callback) callback()
    return
  }

  bot.equip(bestItem, 'hand', (err) => {
    if (err) {
      bot.chat('No pude equipar la herramienta: ' + err.message)
    } else {
      bot.chat(`Equipando ${bestItem.displayName} para picar ${block.name}.`)
    }
    if (callback) callback()
  })
}

// === SEGUIR AL JUGADOR MASTER ===
function followLoop () {
  if (!followMaster || stayStill) return

  const master = getMaster()
  if (!master) {
    bot.chat('No veo al master cerca.')
    return
  }

  const goal = new GoalFollow(master, 1) // distancia 1 bloque
  bot.pathfinder.setGoal(goal, true)
}

// Evento cuando el bot ve moverse entidades (para actualizar el follow)
bot.on('physicTick', () => {
  if (followMaster && !stayStill) {
    const master = getMaster()
    if (master) {
      const goal = new GoalFollow(master, 2)
      bot.pathfinder.setGoal(goal, true)
    }
  }
})

// === COMANDOS POR CHAT ===
bot.on('chat', (username, message) => {
  if (username !== MASTER_NAME) return // solo tu controlas el bot

  const args = message.split(' ')
  const cmd = args[0].toLowerCase()

  if (cmd === '!follow') {
    followMaster = true
    stayStill = false
    bot.chat('Te sigo, jefe.')
    followLoop()
  }

  if (cmd === '!stay') {
    followMaster = false
    stayStill = true
    bot.pathfinder.setGoal(null)
    bot.chat('Me quedo quieto aquí.')
  }

  // !mine piedra, !mine diamond_ore, !mine log etc.
  if (cmd === '!mine') {
    const blockName = args[1]
    if (!blockName) {
      bot.chat('Uso: !mine <nombre_bloque> (ej: stone, oak_log, iron_ore)')
      return
    }
    mineNearestBlock(blockName)
  }
})

// === FUNCIÓN: MINAR EL BLOQUE MÁS CERCANO CON ESE NOMBRE ===
function mineNearestBlock (name) {
  const mcData = require('minecraft-data')(bot.version)

  // Buscar el bloque más cercano en un radio de 16 bloques
  const block = bot.findBlock({
    matching: (b) => b && b.name === name,
    maxDistance: 32
  })

  if (!block) {
    bot.chat(`No encuentro ningún bloque "${name}" cerca.`)
    return
  }

  bot.chat(`Voy a minar el bloque ${name} en ${block.position}`)

  // 1. Ir al bloque
  const goal = new GoalBlock(block.position.x, block.position.y, block.position.z)
  bot.pathfinder.setMovements(new Movements(bot, mcData))
  bot.pathfinder.setGoal(goal, (err) => {
    if (err) {
      bot.chat('No pude llegar al bloque: ' + err.message)
      return
    }
  })

  // Esperar un poco a llegar y luego minar
  bot.once('goal_reached', () => {
    // 2. Equipar mejor herramienta
    equipBestToolForBlock(block, () => {
      // 3. Empezar a minar
      bot.dig(block, (err) => {
        if (err) {
          bot.chat('No pude minar el bloque: ' + err.message)
        } else {
          bot.chat(`Bloque ${name} minado.`)
        }
      })
    })
  })
}

// Log de errores
bot.on('error', (err) => {
  console.log('Error del bot:', err)
})

bot.on('end', () => {
  console.log('El bot se desconectó.')
})
