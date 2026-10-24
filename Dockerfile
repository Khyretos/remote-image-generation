FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server.js ./
COPY lib ./lib
COPY public ./public
# The library (jobs.json) and finished files live here; owned by node so fresh volumes are writable
RUN mkdir -p /data /generated && chown node:node /data /generated
USER node
EXPOSE 3000
CMD ["node", "server.js"]
