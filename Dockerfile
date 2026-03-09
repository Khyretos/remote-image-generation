FROM node:18-alpine

WORKDIR /app

# Copy package files and install dependencies
COPY package*.json ./
RUN npm ci --only=production

# Copy application source
COPY server.js .
COPY public ./public

# Expose the port the app runs on
EXPOSE 3000

# Start the server
CMD ["node", "server.js"]