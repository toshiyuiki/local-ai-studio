FROM node:26.13.1-trixie-slim

WORKDIR /app

# 依存関係のインストール（package-lock.json に固定されたバージョンを使う）
COPY package.json package-lock.json ./
RUN npm ci

COPY . .

EXPOSE 5173

# 開発サーバーをコンテナ外から接続できるように起動する
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]
