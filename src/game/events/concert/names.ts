// The football club on a flag goes by the usual switch for names. The band is named on no cloth and no flag.
import hall from '@region/content/concert/hall.json';
import { businessName } from '../../../core/names';

export const clubName = (): string => businessName({ id: `event:${hall.id}:club`, type: 'club', ...hall.club });
