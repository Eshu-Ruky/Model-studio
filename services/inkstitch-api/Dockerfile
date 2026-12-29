# Cap Studio Hosted Ink/Stitch CLI API
# FastAPI + Eshu-Ruky/cli-anything-inkstitch + Ink/Stitch v3.3.0 + Inkscape (headless) + OFL Stitch Fonts
#
# Local build & run:
#   docker build -t cap-studio-inkstitch services/inkstitch-api
#   docker run -p 8080:8080 cap-studio-inkstitch
FROM python:3.12-slim-bookworm

SHELL ["/bin/bash", "-o", "pipefail", "-c"]

ARG INKSTITCH_VERSION=3.3.0
ARG CLI_REF=54df13cc8e54ba1f1047e73e4ed4d92c122a43ad

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOME=/home/app \
    FONTS_DIR=/srv/fonts \
    PORT=8080

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      inkscape ghostscript libwayland-server0 \
      libgtk-3-0 libsdl2-2.0-0 libnotify4 libxtst6 libxss1 libxxf86vm1 libpulse0 \
      libgirepository-1.0-1 libssh-4 libxml2 \
      fonts-dejavu-core curl xz-utils git ca-certificates \
 && rm -rf /var/lib/apt/lists/*

RUN useradd --create-home --home-dir /home/app app \
 && mkdir -p /srv/fonts /srv/api && chown -R app:app /srv/fonts /srv/api
USER app

# Install Ink/Stitch v3.3.0 where cli-anything-inkstitch discovers it
RUN mkdir -p "$HOME/.config/inkscape/extensions" \
 && curl -fsSL "https://github.com/inkstitch/inkstitch/releases/download/v${INKSTITCH_VERSION}/inkstitch-${INKSTITCH_VERSION}-linux-x86_64.tar.xz" \
    | tar -xJ -C "$HOME/.config/inkscape/extensions"

# Install curated OFL embroidery fonts (including variable-weight TTFs) from Eshu-Ruky/My-Digitize-Studio
RUN git clone -q --depth 1 --filter=blob:none --sparse https://github.com/Eshu-Ruky/My-Digitize-Studio /tmp/mds \
 && git -C /tmp/mds sparse-checkout set fonts \
 && cp -r /tmp/mds/fonts/* /srv/fonts/ \
 && rm -rf /tmp/mds

ENV VIRTUAL_ENV=/home/app/venv PATH=/home/app/venv/bin:$PATH
RUN python -m venv "$VIRTUAL_ENV"

RUN pip install --no-cache-dir \
    "cli-anything-inkstitch[trace,satin,artwork] @ git+https://github.com/Eshu-Ruky/cli-anything-inkstitch@${CLI_REF}"

# Extract exact param schemas from matching Ink/Stitch engine source
RUN git clone -q --depth 1 --branch "v${INKSTITCH_VERSION}" https://github.com/inkstitch/inkstitch /tmp/inkstitch-src \
 && INKSTITCH_SOURCE=/tmp/inkstitch-src cli-anything-inkstitch schema extract \
 && rm -rf /tmp/inkstitch-src

WORKDIR /srv/api
COPY --chown=app:app requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY --chown=app:app app ./app

RUN cli-anything-inkstitch doctor || true

EXPOSE 8080
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080}"]
