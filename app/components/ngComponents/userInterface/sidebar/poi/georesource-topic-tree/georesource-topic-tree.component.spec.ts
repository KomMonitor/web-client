import { SimpleChange } from '@angular/core';
import {
  GeoresourcesDataset,
  GeoresourcesTopicsHierarchy,
} from 'components/ngComponents/models/georesources.models';

import { GeoresourceTopicTreeComponent } from './georesource-topic-tree.component';

describe('GeoresourceTopicTreeComponent', () => {
  function topic(
    topicId: string,
    subTopics: GeoresourcesTopicsHierarchy[] = [],
    poiData: GeoresourcesDataset[] = []
  ): GeoresourcesTopicsHierarchy {
    return {
      aoiCount: 0,
      aoiData: [],
      level: 0,
      loiCount: 0,
      loiData: [],
      ownCount: poiData.length,
      parent: undefined,
      poiCount: poiData.length,
      poiData,
      subTopics,
      topicDescription: '',
      topicId,
      topicName: topicId,
      topicResource: 'georesource',
      topicType: '',
      totalCount: poiData.length,
      wfsCount: 0,
      wfsData: [],
      wmsCount: 0,
      wmsData: [],
      isSelected: false,
    };
  }

  it('expands only the topic path that contains a shared georesource', () => {
    const sharedGeoresource = { georesourceId: 'g-1' } as GeoresourcesDataset;
    const sharedChild = topic('shared-child', [], [sharedGeoresource]);
    const sharedParent = topic('shared-parent', [sharedChild]);
    const unrelated = topic('unrelated');
    const component = new GeoresourceTopicTreeComponent();
    component.topics = [sharedParent, unrelated];
    component.expandedGeoresourceIds = ['g-1'];

    component.ngOnChanges({
      topics: new SimpleChange(undefined, component.topics, true),
    });

    expect(component.collapsedTopicIds).not.toContain('shared-parent');
    expect(component.collapsedTopicIds).not.toContain('shared-child');
    expect(component.collapsedTopicIds).toContain('unrelated');
  });
});
