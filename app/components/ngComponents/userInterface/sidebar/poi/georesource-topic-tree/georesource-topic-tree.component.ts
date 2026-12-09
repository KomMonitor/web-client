import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TopicElementComponent } from 'components/ngComponents/common/topic-element/topic-element.component';
import {
  GeoresourcesDataset,
  GeoresourcesTopicsHierarchy,
} from 'components/ngComponents/models/georesources.models';
import { GeoresourceVectorElementComponent } from '../georesource-vector-element/georesource-vector-element.component';
import { GeoresourceWmsElementComponent } from '../georesource-wms-element/georesource-wms-element.component';
import { GeoresourceWfsElementComponent } from '../georesource-wfs-element/georesource-wfs-element.component';

/**
 * Renders the georesource topic hierarchy recursively (arbitrary depth) instead
 * of the previously hand-unrolled four levels. Each node shows a collapsible
 * header and, when it carries own datasets, a card-style row per dataset
 * (`app-georesource-vector-element` for POI/LOI/AOI, plus the WMS/WFS
 * counterparts).
 *
 * Collapse state is owned by this component (mirroring the indicators
 * `app-topic-tree`); topic/dataset side effects are delegated to the parent via
 * outputs.
 */
@Component({
  selector: 'app-georesource-topic-tree',
  templateUrl: './georesource-topic-tree.component.html',
  styleUrls: ['./georesource-topic-tree.component.scss'],
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    GeoresourceVectorElementComponent,
    GeoresourceWmsElementComponent,
    GeoresourceWfsElementComponent,
    TopicElementComponent,
  ],
})
export class GeoresourceTopicTreeComponent implements OnChanges {
  @Input() topics: GeoresourcesTopicsHierarchy[] = [];
  @Input() expandedGeoresourceIds: string[] = [];
  @Input() showFavSelection = false;
  @Input() showPerDatasetDateColumn = true;
  @Input() topicFavItems: string[] = [];
  @Input() poiFavItems: string[] = [];
  @Input() wmsFavItems: string[] = [];

  @Output() showAllOnTopic = new EventEmitter<GeoresourcesTopicsHierarchy>();
  @Output() topicFavToggled = new EventEmitter<string>();
  @Output() toggleGeoresourceOnMap = new EventEmitter<GeoresourcesDataset>();
  @Output() toggleWmsOnMap = new EventEmitter<any>();
  @Output() toggleWfsOnMap = new EventEmitter<any>();
  @Output() selectedDateChange = new EventEmitter<GeoresourcesDataset>();
  @Output() zoomToLayer = new EventEmitter<GeoresourcesDataset>();
  @Output() exportGeoresource = new EventEmitter<GeoresourcesDataset>();
  @Output() poiFavToggled = new EventEmitter<string | null | undefined>();
  @Output() poiLabelVisibilityChange = new EventEmitter<GeoresourcesDataset>();
  @Output() wmsFavToggled = new EventEmitter<string | null | undefined>();
  @Output() wfsColorChange = new EventEmitter<any>();

  collapsedTopicIds: string[] = [];

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['topics'] || changes['expandedGeoresourceIds']) {
      this.collapsedTopicIds = [];
      this.initCollapsedState(this.topics);
      this.expandTopicsForGeoresources(this.topics, new Set(this.expandedGeoresourceIds));
    }
  }

  onTopicClick(topicId: string): void {
    if (this.collapsedTopicIds.includes(topicId)) {
      this.collapsedTopicIds = this.collapsedTopicIds.filter((e) => e !== topicId);
    } else {
      this.collapsedTopicIds.push(topicId);
    }
  }

  isTopicFav(topicId: string): boolean {
    return this.topicFavItems.includes(topicId);
  }

  /** True if the topic or any of its descendants has a selected dataset. */
  checkHierarchyPoiSelected(topic: GeoresourcesTopicsHierarchy): boolean {
    if (
      topic.poiData.some((e) => e.isSelected === true) ||
      topic.aoiData.some((e) => e.isSelected === true) ||
      topic.loiData.some((e) => e.isSelected === true) ||
      topic.wmsData.some((e: any) => e.isSelected === true)
    ) {
      return true;
    }
    return topic.subTopics.some((sub) => this.checkHierarchyPoiSelected(sub));
  }

  private initCollapsedState(topics: GeoresourcesTopicsHierarchy[]): void {
    if (!topics) {
      return;
    }
    topics.forEach((topic) => {
      this.collapsedTopicIds.push(topic.topicId);
      if (topic.subTopics?.length > 0) {
        this.initCollapsedState(topic.subTopics);
      }
    });
  }

  private expandTopicsForGeoresources(
    topics: GeoresourcesTopicsHierarchy[],
    georesourceIds: Set<string>
  ): boolean {
    let containsSharedGeoresource = false;

    for (const topic of topics) {
      const containsSharedDataset = [...topic.poiData, ...topic.loiData, ...topic.aoiData].some(
        (dataset) => georesourceIds.has(dataset.georesourceId)
      );
      const containsSharedChild = this.expandTopicsForGeoresources(topic.subTopics, georesourceIds);

      if (containsSharedDataset || containsSharedChild) {
        this.collapsedTopicIds = this.collapsedTopicIds.filter((id) => id !== topic.topicId);
        containsSharedGeoresource = true;
      }
    }

    return containsSharedGeoresource;
  }
}
