# Disposable Wazuh agent used to prove live SOAR actions safely.
# Its firewall and account changes stay inside this container.
FROM ubuntu:24.04
ARG WAZUH_VERSION=4.14.10-1
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl gnupg iptables python3 procps iproute2 passwd lsb-release \
 && curl -fsSL https://packages.wazuh.com/key/GPG-KEY-WAZUH | gpg --dearmor -o /usr/share/keyrings/wazuh.gpg \
 && echo "deb [signed-by=/usr/share/keyrings/wazuh.gpg] https://packages.wazuh.com/4.x/apt/ stable main" > /etc/apt/sources.list.d/wazuh.list \
 && apt-get update \
 && WAZUH_MANAGER=127.0.0.1 apt-get install -y --no-install-recommends wazuh-agent=${WAZUH_VERSION} \
 && rm -rf /var/lib/apt/lists/* \
 && useradd -m -s /bin/bash soartest
COPY active-response/linux/vigilance_ar.py /tmp/vigilance_ar.py
RUN for n in vigilance-block-ip vigilance-isolate vigilance-user vigilance-forensics; do \
      install -m 750 -o root -g wazuh /tmp/vigilance_ar.py /var/ossec/active-response/bin/$n; done \
 && rm /tmp/vigilance_ar.py
COPY testbed/entrypoint.sh /entrypoint.sh
RUN chmod 755 /entrypoint.sh
ENTRYPOINT ["/entrypoint.sh"]
