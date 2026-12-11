FROM node:22-alpine

WORKDIR /app

# Download server.js and install express
RUN wget -qO /app/server.js https://raw.githubusercontent.com/jdjdhdh82727/vpn-gateway-manager/refs/heads/main/server.js \
    && npm init -y >/dev/null 2>&1 \
    && npm install --omit=dev express \
    && npm cache clean --force

ENV HOST=0.0.0.0
ENV PORT=8080

EXPOSE 8080

CMD ["node", "server.js"]
