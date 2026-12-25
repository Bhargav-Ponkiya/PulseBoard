import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import axios from 'axios';
import { Repository } from 'typeorm';
import { createSafeLookup } from '@app/common';
import { splitList } from '@app/config';
import {
  AlertChannel,
  ChannelType,
  Incident,
  likelyCause,
} from '@app/database';

type NotificationKind = 'opened' | 'rca_ready' | 'resolved';

const COLORS: Record<NotificationKind, number> = {
  opened: 0xe5484d,
  rca_ready: 0x8e4ec6,
  resolved: 0x30a46c,
};

/** Sends incident notifications to Discord, Slack and generic webhooks. */
@Injectable()
export class NotifierService {
  private readonly logger = new Logger(NotifierService.name);
  private readonly lookup = createSafeLookup(false);

  constructor(
    @InjectRepository(AlertChannel)
    private readonly channels: Repository<AlertChannel>,
    private readonly config: ConfigService,
  ) {}

  /** Delivers one notification to every active channel of the project; returns how many succeeded. */
  async notify(incident: Incident, kind: NotificationKind): Promise<number> {
    const channels = await this.channels.find({
      where: { projectId: incident.projectId, isActive: true },
    });
    let delivered = 0;
    for (const channel of channels) {
      const ok = await this.deliver(channel, incident, kind);
      if (ok) delivered += 1;
    }
    return delivered;
  }

  private incidentUrl(incident: Incident): string {
    const base = splitList(this.config.get<string>('FRONTEND_URL'))[0] ?? '';
    return `${base}/app/${incident.projectId}/incidents/${incident.id}`;
  }

  private summary(
    incident: Incident,
    kind: NotificationKind,
  ): { title: string; text: string } {
    if (kind === 'resolved') {
      return {
        title: `Resolved: ${incident.title}`,
        text: `Resolved (${incident.resolvedReason ?? 'manual'}).`,
      };
    }
    if (kind === 'rca_ready' && incident.rca) {
      return {
        title: `Root cause: ${incident.title}`,
        text: `${incident.rca.summary}\nConfidence: ${incident.rca.confidence}. Fix: ${incident.rca.immediateFix}`,
      };
    }
    const suspect = likelyCause(incident.suspectCommits);
    return {
      title: `Incident: ${incident.title}`,
      text: [
        `${incident.errorCount} errors in ${incident.service}.`,
        suspect
          ? `Suspect commit ${suspect.sha.slice(0, 7)} by ${suspect.author}: ${suspect.message.split('\n')[0]}`
          : 'No likely culprit among recent commits.',
        'AI root-cause report is being generated.',
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }

  private payload(
    channel: AlertChannel,
    incident: Incident,
    kind: NotificationKind,
  ): Record<string, unknown> {
    const url = this.incidentUrl(incident);
    const { title, text } = this.summary(incident, kind);
    switch (channel.type) {
      case ChannelType.DISCORD:
        return {
          username: 'PulseBoard',
          embeds: [
            {
              title: title.slice(0, 250),
              url,
              description: text.slice(0, 2000),
              color: COLORS[kind],
            },
          ],
        };
      case ChannelType.SLACK:
        return {
          text: `${title}\n${text}\n${url}`,
          blocks: [
            {
              type: 'section',
              text: {
                type: 'mrkdwn',
                text: `*<${url}|${title.slice(0, 200)}>*\n${text.slice(0, 2500)}`,
              },
            },
          ],
        };
      default:
        return {
          event: `incident.${kind}`,
          incident: {
            id: incident.id,
            title: incident.title,
            service: incident.service,
            status: incident.status,
            severity: incident.severity,
            startedAt: incident.startedAt,
            url,
            rca: kind === 'rca_ready' ? incident.rca : undefined,
          },
        };
    }
  }

  private async deliver(
    channel: AlertChannel,
    incident: Incident,
    kind: NotificationKind,
  ): Promise<boolean> {
    let status: number | null = null;
    let error: string | null = null;
    try {
      const response = await axios.post(
        channel.webhookUrl,
        this.payload(channel, incident, kind),
        {
          timeout: 8000,
          maxRedirects: 0,
          lookup: this.lookup,
          validateStatus: () => true,
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'PulseBoard-Alerts/2.0',
          },
        },
      );
      status = response.status;
      if (status >= 300) error = `HTTP ${status}`;
    } catch (e) {
      error = e instanceof Error ? e.message.slice(0, 300) : 'delivery failed';
    }
    await this.channels.update(
      { id: channel.id },
      {
        lastDeliveryAt: new Date(),
        lastDeliveryStatus: status,
        lastDeliveryError: error,
      },
    );
    if (error)
      this.logger.warn(`Channel ${channel.name} delivery failed: ${error}`);
    return error === null;
  }
}
