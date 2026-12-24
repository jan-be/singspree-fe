import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { TextPage } from "./WrapperPage";
import FireTvContent from "./compliance/content/FireTvContent";
import { amazonStore } from "../logic/amazonStore";

/** /firetv: the Fire TV app, with a link to it in the visitor's own Amazon store */
const FireTvPage = () => {
  const { t } = useTranslation();
  const store = useMemo(amazonStore, []);
  return (
    <TextPage>
      <FireTvContent text={key => t(`firetv.${key}`)} store={store} />
    </TextPage>
  );
};

export default FireTvPage;
