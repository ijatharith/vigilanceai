FROM alpine:3.22

RUN apk add --no-cache openssh-client

COPY reconnect.sh /usr/local/bin/reconnect.sh
RUN sed -i 's/\r$//' /usr/local/bin/reconnect.sh

ENTRYPOINT ["/bin/sh", "/usr/local/bin/reconnect.sh"]
