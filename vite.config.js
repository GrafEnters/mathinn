import {defineConfig} from 'vite'

// Относительные пути: страница работает и на github.io/<репозиторий>/, и на любом другом хостинге.
export default defineConfig({base: './', build: {target: 'es2022'}})
