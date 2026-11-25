FROM node:24-alpine AS build
WORKDIR /app
# vite 8 (rolldown) требует честной установки опциональных нативных биндингов:
# копируем lock-файл и ставим ci-стилем, без копирования мусора
COPY package.json package-lock.json ./
# @playwright/test не нужен в образе: браузеры в образ не тянем
RUN PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci
COPY . .
# Отпечаток исходников (sha1 по отсортированному списку файлов входов сборки):
# live-смоук сверяет его с рабочим деревом — «образ = то, что на диске»,
# независимо от времени сборки и кэша слоёв (api/scripts/smoke_live.sh)
RUN find src index.html package.json package-lock.json vite.config.ts tsconfig.json nginx.conf \
        -type f | LC_ALL=C sort | xargs sha1sum | sha1sum | cut -d' ' -f1 > /app/.source-hash
RUN npm run build

FROM nginx:1.29-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY --from=build /app/.source-hash /opt/prtool-source-hash
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
