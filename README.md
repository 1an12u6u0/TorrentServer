# TorrentServer

This is a self-hosted dashboard for managing torrents ,it is really simple to use and set up.

I recommend using it for personal use since it isn't that secure.

## Live Demo

[Try TorrentServer](https://1an1sucu0.github.io/TorrentServer/login.html)

Demo password: `demo`

to reset the contents of the demo, close the tab then open the demo again

## Features

- Single and batch torrent uploads
- Pause, resume, recheck, reannounce, and remove torrents
- Torrent details, file lists, and tracker information
- Live system monitoring for CPU, memory, network, and storage
- Configurable download folders
- Password-based login and persistent torrent state
- Docker Compose deployment

## Requirements

- Docker Engine
- Docker Compose
- Writable storage for downloads and application data

See the [Docker installation guide](https://docs.docker.com/engine/install/) and [Compose installation guide](https://docs.docker.com/compose/install/).

## Quick start

Run the following commands from the project directory.

Or use the following command in the project directory:
```bash
uvicorn api:app --app-dir src --host 0.0.0.0 --port 8000
```

Open [http://localhost:8000](http://localhost:8000) in your browser.

### 1. Configure your environment

Create a file named `.env` beside `docker-compose.yml`.

```env
server_password=replace-with-a-long-unique-password
cookie_secure=0

PATH_MOVIES=/downloads/movies
PATH_SHOWS=/downloads/shows
```

Replace the example password before starting. Each `PATH_` variable creates a download-folder option. Use paths inside the container.

Keep `.env` private and exclude it from Git.

### 2. Configure storage

Create the host directories

```bash
mkdir -p data downloads/movies downloads/shows
```

Use the following `docker-compose.yml` or adapt the volumes in your existing file.

```yaml
services:
  torrent-server:
    build: .
    container_name: torrent-server
    restart: unless-stopped
    env_file:
      - .env
    ports:
      - "8000:8000"
      - "5555:5555/tcp"
      - "5555:5555/udp"
    volumes:
      - ./data:/app/data
      - ./downloads:/downloads
    stop_grace_period: 45s
    logging:
      driver: json-file
      options:
        max-size: "2m"
        max-file: "3"
```

The left side of each volume mapping is the host path. The right side is the container path. To use another disk, add a bind mount and update the corresponding `PATH_` value in `.env`.

```yaml
    volumes:
      - ./data:/app/data
      - ./downloads:/downloads
      - /path/to/another/disk:/downloads/movies
```

Ensure the host disk is mounted and the directories are writable before starting. For removable disks, consider long-form bind mounts with `create_host_path: false`.

### 3. Start the server

```bash
docker compose up -d --build
docker compose ps
```

Open [http://localhost:8000](http://localhost:8000) and log in using the password from `.env`.

## LAN access

Keep the dashboard off the public internet. HTTP does not encrypt passwords or cookies. Use HTTPS or a private VPN for secure access. Set `cookie_secure=1` when serving the application over HTTPS. The application currently relies on session authentication and has limited cross-site protection.

## Common commands

| Task | Command |
| --- | --- |
| View logs | `docker compose logs -f` |
| Check status | `docker compose ps` |
| Stop | `docker compose stop` |
| Start | `docker compose start` |
| Restart | `docker compose restart` |
| Rebuild after code changes | `docker compose up -d --build` |
| Apply environment changes | `docker compose up -d --force-recreate` |
| Remove container and network | `docker compose down` |

Ctrl+C stops following logs. The detached container continues running.

## Data and backups

The `data/` directory stores application logs and torrent resume state. Downloaded files remain in the host directories mounted into the container.

Stop the server before backing up `data/`. Back up your download folders and keep a secure copy of `.env` as well. Resume files can contain absolute paths, so preserve the same container paths when restoring.

Docker's log rotation settings limit container logs. Configure a rotating Python file handler separately to limit `data/logs/server.log`.

## Troubleshooting

### Login fails

Inspect the `POST /auth/login` response in your browser's Network tab.

- **401** — check the password in `.env` and recreate the container.
- **403** — check whether the running API still has an origin or other access check enabled.
- **200 followed by a login redirect** — check that cookies are enabled and `cookie_secure=0` for HTTP.

Check whether the password variable is present without printing it

```bash
docker compose exec torrent-server python -c "import os; print('Password configured:', bool(os.getenv('server_password')))"
```

### Port already in use

```bash
ss -ltnp 'sport = :8000'
docker ps
```

Check for duplicate port mappings in Compose. To use a different host port, change the web mapping to `"8001:8000"`.

### Storage unavailable

Check that the host disk is mounted, the source folders exist, and the container can write to them. The `PATH_` values must match the paths visible inside the container.

### Container fails to start

```bash
docker compose logs --tail=80
```

Check the output for missing environment variables, invalid mounts, or dependency errors.

---

Use TorrentServer only for files you have permission to download and share.
