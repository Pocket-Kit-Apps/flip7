import { registerSW } from 'virtual:pwa-register'
import { start } from './app'
import './styles.css'

registerSW({ immediate: true })

const mount = document.querySelector<HTMLElement>('#app')
if (!mount) throw new Error('Missing #app')
start(mount)
